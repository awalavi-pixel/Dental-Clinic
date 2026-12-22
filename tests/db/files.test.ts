import { sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/dates";
import { MAX_UPLOAD_BYTES } from "@/lib/files";
import { readUpload, storedFileResponse, storeFile } from "@/server/files";
import { documentPreview, profilePhoto } from "@/server/images";
import { consentSchema, createDocument, documentSchema, getDocumentFile, listGallery, listPatientConsents, listPatientDocuments, recordConsent, removeDocument, setMarketingApproval, updateDocument, withdrawConsent, type StoredFile } from "@/server/services/documents";
import { storageProblem, storageStatus } from "@/server/storage";
import { listPatientVisits } from "@/server/services/clinical";
import { startStorage } from "../support/fake-storage";
import { openClinic, refusal, register, treat, treatmentId, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
let storage: Awaited<ReturnType<typeof startStorage>>;
let photo: Buffer;

beforeAll(async () => {
  clinic = await openClinic();
  storage = await startStorage();
  photo = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#7aa" } }).withExif({ IFD0: { Copyright: "Phone" } }).jpeg().toBuffer();
});
afterAll(() => storage.stop());

const file = (content: BlobPart, name: string, type = "application/octet-stream") => new File([content], name, { type });

/** Uploads a file the way the document form does. */
async function store(entry: File): Promise<StoredFile> {
  const read = await readUpload(entry);
  if (!read.ok || !read.upload) throw new Error("The upload was refused");
  const { bytes, type, name, size } = read.upload;
  const previewKey = type === "application/pdf" ? null : await storeFile("previews", await documentPreview(bytes), "image/webp");
  return { key: await storeFile("documents", bytes, type), previewKey, name, type, size };
}

const details = (change: object = {}) => documentSchema(clinic.today).parse({ category: "xray", title: "OPG", takenOn: clinic.today, ...change });
const consent = (type = "marketing_photos") => consentSchema(clinic.today).parse({ type, grantedOn: clinic.today });

describe("before storage is set up", () => {
  it("says so instead of losing the file", async () => {
    expect(storageStatus()).toEqual({ ready: false, error: null });
    expect(await refusal(storeFile("documents", new Uint8Array(photo), "image/jpeg"))).toMatch(/not configured/);
    vi.stubEnv("STORAGE_BUCKET", "patient-files");
    expect(storageStatus()).toMatchObject({ ready: false, error: expect.stringContaining("STORAGE_ENDPOINT") });
    Object.entries(storage.environment).forEach(([name, setting]) => vi.stubEnv(name, setting));
    expect(storageStatus()).toEqual({ ready: true, error: null });
  });

  it("is asked whether it works, so a wrong setting shows before the first upload fails", async () => {
    expect(await storageProblem()).toBeNull();
    vi.stubEnv("STORAGE_BUCKET", "patient-fils");
    vi.resetModules();
    const withWrongName = await import("@/server/storage");
    expect(await withWrongName.storageProblem()).toContain("no bucket named patient-fils");
    vi.stubEnv("STORAGE_BUCKET", storage.environment.STORAGE_BUCKET);
  });
});

describe("uploads", () => {
  it("stores the file as it came under a random name, with a small preview without the phone's details", async () => {
    const stored = await store(file(new Uint8Array(photo), "C:\\Users\\clinic\\Ayesha Khan OPG.jpg"));
    expect(stored).toMatchObject({ name: "Ayesha Khan OPG.jpg", type: "image/jpeg", size: photo.length });
    expect(stored.key).toMatch(/^documents\/[0-9a-f-]{36}\.jpg$/);
    expect(storage.files.get(`/patient-files/${stored.key}`)?.body.equals(photo)).toBe(true);
    const preview = await sharp(storage.files.get(`/patient-files/${stored.previewKey}`)!.body).metadata();
    expect([preview.format, preview.width, preview.height, preview.exif]).toEqual(["webp", 640, 360, undefined]);
    const face = await sharp(Buffer.from(await profilePhoto(new Uint8Array(photo)))).metadata();
    expect([face.width, face.height]).toEqual([320, 320]);
  });

  it("goes by the content, not by the name or type the browser gives", async () => {
    expect(await readUpload(file("<script>alert(1)</script>", "xray.jpg", "image/jpeg"))).toMatchObject({ ok: false });
    expect(await readUpload(file("<svg onload=alert(1)>", "logo.svg", "image/svg+xml"))).toMatchObject({ ok: false });
    expect(await readUpload(file("%PDF-1.7 …", "report.exe"))).toMatchObject({ ok: true, upload: { type: "application/pdf" } });
    expect(await readUpload(file("%PDF-1.7 …", "logo.pdf"), "picture")).toMatchObject({ ok: false });
    expect(await readUpload(file(new Uint8Array(MAX_UPLOAD_BYTES + 1), "huge.jpg"))).toMatchObject({ ok: false, error: expect.stringContaining("up to") });
    expect(await readUpload(file("", "empty.jpg"))).toEqual({ ok: true, upload: null });
    // A picture that is cut off is recognised when its preview is made.
    expect(await refusal(documentPreview(new Uint8Array(photo.subarray(0, 40))))).toMatch(/could not be read/);
  });

  it("is served back unchanged and never cached", async () => {
    const stored = await store(file(new Uint8Array(photo), 'عائشہ "OPG".jpg'));
    const response = await storedFileResponse(stored);
    expect(Buffer.from(await response.arrayBuffer()).equals(photo)).toBe(true);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toMatch(/^inline; filename="[\w.\- ]+"; filename\*=UTF-8''/);
    expect((await storedFileResponse({ ...stored, key: "documents/missing.jpg" })).status).toBe(404);
  });
});

describe("patient documents", () => {
  it("stays in the patient's file with its procedure, and is marked rather than deleted", async () => {
    const { id: patientId } = await register(clinic);
    const other = await register(clinic);
    await treat(clinic, patientId, { procedures: [{ treatmentId: await treatmentId("Root Canal Treatment"), teeth: ["36"] }] });
    const [visit] = await listPatientVisits(patientId);
    const treatmentRecordId = visit.records[0].id;
    const { id } = await createDocument(clinic.owner, patientId, details({ treatmentRecordId }), await store(file(new Uint8Array(photo), "opg.jpg")));
    expect(await listPatientDocuments(patientId)).toMatchObject([{ id, title: "OPG", procedureName: "Root Canal Treatment", procedureTeeth: ["36"], hasPreview: true, uploadedByName: "Dr. Test Owner" }]);
    expect(await refusal(createDocument(clinic.owner, other.id, details({ treatmentRecordId }), await store(file(new Uint8Array(photo), "opg.jpg"))))).toMatch(/this patient's procedures/);

    await updateDocument(clinic.owner, id, details({ title: "OPG before treatment", takenOn: addDays(clinic.today, -1) }));
    await removeDocument(clinic.owner, id, "Wrong patient");
    expect(await listPatientDocuments(patientId)).toMatchObject([{ title: "OPG before treatment", deleteReason: "Wrong patient", deletedByName: "Dr. Test Owner" }]);
    expect(await getDocumentFile(id)).toMatchObject({ key: expect.stringMatching(/^documents\//) });
    expect(await refusal(removeDocument(clinic.owner, id, "Again"))).toMatch(/was removed/);
    expect(await value(sql`select count(*) from audit_logs where entity_id = ${id}`)).toBe("3");
  });

  it("does not take a date in the future or a PDF as a treatment photo", async () => {
    expect(documentSchema(clinic.today).safeParse({ category: "xray", title: "X", takenOn: addDays(clinic.today, 1) }).success).toBe(false);
    const { id: patientId } = await register(clinic);
    const { id } = await createDocument(clinic.owner, patientId, details({ category: "report", title: "Lab report" }), await store(file("%PDF-1.7 …", "lab.pdf")));
    expect(await refusal(updateDocument(clinic.owner, id, details({ category: "photo_before", title: "Lab report" })))).toMatch(/must be images/);
  });
});

describe("photos for the gallery", () => {
  it("needs the patient's signed consent, and leaves the gallery when the consent is withdrawn", async () => {
    const { id: patientId } = await register(clinic, { fullName: "Gallery Patient" });
    const { id } = await createDocument(clinic.owner, patientId, details({ category: "photo_after", title: "After whitening" }), await store(file(new Uint8Array(photo), "after.jpg")));
    expect(await refusal(setMarketingApproval(clinic.owner, id, true))).toMatch(/signed consent/);
    // Consent to treatment is not consent to showing photos.
    await recordConsent(clinic.owner, patientId, consent("treatment"), await store(file("%PDF-1.7 …", "treatment.pdf")));
    expect(await refusal(setMarketingApproval(clinic.owner, id, true))).toMatch(/signed consent/);
    await recordConsent(clinic.owner, patientId, consent(), await store(file("%PDF-1.7 …", "photos.pdf")));
    await setMarketingApproval(clinic.owner, id, true);
    const gallery = await listGallery({});
    expect(gallery).toHaveLength(1);
    expect(JSON.stringify(gallery)).not.toContain("Gallery Patient");

    const marketing = (await listPatientConsents(patientId)).find((c) => c.type === "marketing_photos")!;
    // The signed form itself cannot be removed while it documents a consent.
    expect(await refusal(removeDocument(clinic.owner, marketing.documentId!, "Test"))).toMatch(/stays with its consent record/);
    await withdrawConsent(clinic.owner, marketing.id, "Changed their mind");
    expect(await listGallery({})).toEqual([]);
    expect(await refusal(setMarketingApproval(clinic.owner, id, true))).toMatch(/signed consent/);
    expect(await refusal(withdrawConsent(clinic.owner, marketing.id, "Again"))).toMatch(/already withdrawn/);
  });

  it("only takes before and after photos", async () => {
    const { id: patientId } = await register(clinic);
    await recordConsent(clinic.owner, patientId, consent(), await store(file("%PDF-1.7 …", "photos.pdf")));
    const { id } = await createDocument(clinic.owner, patientId, details(), await store(file(new Uint8Array(photo), "opg.jpg")));
    expect(await refusal(setMarketingApproval(clinic.owner, id, true))).toMatch(/Only before and after photos/);
    await expect(import("@/lib/db").then(({ db }) => db.execute(sql`update documents set approved_for_marketing = true where id = ${id}`))).rejects.toThrow();
  });
});
