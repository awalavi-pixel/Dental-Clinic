import { formatDate } from "./dates";
import { genderLabels, patientCategoryLabels, registrationSourceLabels } from "./labels";
import { parseDay } from "./search-query";
import { formatList, pluralize } from "./utils";

/**
 * The columns of an existing patient list that can be imported. The template, the headings recognised in the
 * clinic's own list, and what is said about a cell that cannot be read all come from here.
 */

/** Longest list imported at once, and the largest file read for it. */
export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 3 * 1024 * 1024;

/** A heading or a choice without capitals, spaces and punctuation: "Father's Name:" is "fathersname". */
const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

type Kind = {
  /** The text of a cell as the registration form would send it, or null when it cannot be read. */
  read: (text: string) => string | null;
  /** What to do about a cell that cannot be read. */
  advice?: string;
  /** The value in words, so that a mix-up of day and month shows. */
  describe?: (value: string) => string;
  /** The words to choose from. */
  choices?: string[];
  /** The cell format in the template. Everything else is text there, so that Excel keeps the zero phone numbers start with and does not shorten a CNIC. */
  format?: string;
};

const text: Kind = { read: (cell) => cell };

/** A spreadsheet drops the zero a number starts with: 3001234567 was 0300 1234567. */
const phone: Kind = { read: (cell) => (/^[1-9]\d{9}$/.test(cell) ? `0${cell}` : cell) };

const day: Kind = { read: parseDay, advice: "Write the day, month and year, such as 15/03/1990.", describe: (value) => formatDate(value), format: "dd/mm/yyyy" };

const years: Kind = {
  read(cell) {
    const number = /^(\d{1,3})(\s*(y|yrs?|years?)\.?)?$/i.exec(cell)?.[1];
    return number && Number(number) <= 120 ? number : null;
  },
  advice: "Write the age in years, such as 36.",
  describe: (value) => pluralize(Number(value), "year"),
};

const oneOf = (labels: Record<string, string>, short: Record<string, string> = {}): Kind => ({
  read: (cell) => Object.keys(labels).find((value) => plain(labels[value]) === plain(cell)) ?? short[plain(cell)] ?? null,
  advice: `Use one of these: ${Object.values(labels).join(", ")}.`,
  describe: (value) => labels[value],
  choices: Object.values(labels),
});

type Column = {
  /** The heading in the template, which is also the one in the data export. */
  heading: string;
  /** Other headings lists have for the same thing. */
  also?: string[];
  kind: Kind;
  /** Nobody can be registered without it. */
  needed?: true;
  /** For the template: what to write, and an example. */
  help: string;
  example: string;
};

const COLUMNS = {
  fullName: { heading: "Name", also: ["Full name", "Patient name", "Name of patient", "Patient"], kind: text, needed: true, help: "The patient's full name. Needed.", example: "Ayesha Khan" },
  phone: {
    heading: "Phone",
    also: ["Phone number", "Phone no", "Mobile", "Mobile number", "Mobile no", "Cell", "Cell number", "Cell no", "Contact", "Contact number", "Contact no", "Telephone", "Tel", "Ph"],
    kind: phone,
    needed: true,
    help: "One number. Needed. For a child, the number of a parent.",
    example: "0300-1234567",
  },
  whatsapp: { heading: "WhatsApp", also: ["WhatsApp number", "WhatsApp no"], kind: phone, help: "Only when it is another number than the phone.", example: "0321-1234567" },
  gender: { heading: "Gender", also: ["Sex"], kind: oneOf(genderLabels, { m: "male", f: "female" }), help: `${formatList(Object.values(genderLabels))}.`, example: "Female" },
  dateOfBirth: { heading: "Date of birth", also: ["DOB", "Birth date", "Birthday"], kind: day, help: "Day, month and year.", example: "15/03/1990" },
  ageYears: { heading: "Age", also: ["Age in years"], kind: years, help: "Years at the time of registration, when the date of birth is not known.", example: "36" },
  email: { heading: "Email", also: ["Email address"], kind: text, help: "", example: "ayesha@example.com" },
  cnic: { heading: "CNIC", also: ["CNIC number", "CNIC no", "NIC"], kind: text, help: "13 digits, with or without dashes.", example: "42101-1234567-1" },
  address: { heading: "Address", also: ["Home address"], kind: text, help: "", example: "House 12, Block 13, Federal B. Area" },
  city: { heading: "City", kind: text, help: "", example: "Karachi" },
  guardianName: { heading: "Guardian", also: ["Guardian name", "Father", "Father name", "Father's name", "Father / Husband", "Father / Husband name", "Parent"], kind: text, help: "Whoever is responsible for the patient, such as a parent.", example: "Imran Khan" },
  emergencyContactName: { heading: "Emergency contact", also: ["Emergency contact name"], kind: text, help: "Whom to call in an emergency.", example: "Sana Khan" },
  emergencyContactPhone: { heading: "Emergency phone", also: ["Emergency contact phone", "Emergency contact number", "Emergency number"], kind: phone, help: "Their phone number.", example: "0333-1234567" },
  emergencyContactRelation: { heading: "Relation", also: ["Relationship"], kind: text, help: "What they are to the patient.", example: "Sister" },
  registrationDate: { heading: "Registered on", also: ["Registration date", "Date of registration", "Date registered"], kind: day, help: "The day the patient first came. Without it, the day of the last visit counts, or else the one chosen for the import.", example: "02/11/2021" },
  lastVisit: { heading: "Last visit", also: ["Last visit date", "Date of last visit", "Last visited", "Last seen", "Last appointment"], kind: day, help: "The day the patient was last here. The recall list goes by it.", example: "14/08/2025" },
  category: { heading: "Category", kind: oneOf(patientCategoryLabels), help: `${formatList(Object.values(patientCategoryLabels))}. Regular when left empty.`, example: "Regular" },
  registrationSource: { heading: "How they found us", also: ["Registration source", "Source"], kind: oneOf(registrationSourceLabels), help: `${formatList(Object.values(registrationSourceLabels))}. Other when left empty.`, example: "Referral" },
  referredByName: { heading: "Referred by", also: ["Reference"], kind: text, help: "Who recommended the clinic.", example: "Bilal Ahmed" },
  allergies: { heading: "Allergies", also: ["Allergy"], kind: text, help: "Shown as a warning wherever the patient is treated.", example: "Penicillin" },
  medicalAlerts: { heading: "Medical alerts", also: ["Medical alert"], kind: text, help: "Anything else to be careful about, shown as a warning too.", example: "Takes blood thinners" },
  internalNotes: { heading: "Internal notes", also: ["Notes", "Remarks", "Comments"], kind: text, help: "Seen by staff only, such as the number of the old paper file.", example: "Old file 1182" },
} satisfies Record<string, Column>;

export type ImportField = keyof typeof COLUMNS;
export const IMPORT_COLUMNS: Record<ImportField, Column> = COLUMNS;
export const IMPORT_FIELDS = Object.keys(COLUMNS) as ImportField[];
const NEEDED = IMPORT_FIELDS.filter((field) => IMPORT_COLUMNS[field].needed);

const byHeading = (headings: (column: Column) => string[]) => new Map(IMPORT_FIELDS.flatMap((field) => headings(IMPORT_COLUMNS[field]).map((heading) => [plain(heading), field] as const)));
const OWN_HEADINGS = byHeading((column) => [column.heading]);
const OTHER_HEADINGS = byHeading((column) => column.also ?? []);

/**
 * What each column of a list holds, by its headings; null for a column that is not imported. When two columns
 * could be the same thing, the one with the template's heading is taken, or else the first. Returns null for a
 * row that cannot be the headings, because the needed columns are not in it.
 */
export function readHeadings(cells: string[]): (ImportField | null)[] | null {
  const fields: (ImportField | null)[] = cells.map(() => null);
  for (const headings of [OWN_HEADINGS, OTHER_HEADINGS]) {
    cells.forEach((cell, i) => {
      const field = headings.get(plain(cell));
      if (field && !fields.includes(field)) fields[i] = field;
    });
  }
  return NEEDED.every((field) => fields.includes(field)) ? fields : null;
}

/** What was read from a cell, in words, or null when it cannot be read. */
export function describeCell(field: ImportField, cell: string): string | null {
  const { read, describe = (value) => value } = IMPORT_COLUMNS[field].kind;
  const value = read(cell);
  return value === null ? null : describe(value);
}

/** Says which cell of a row is wrong, and what to do about it. */
export const cellProblem = (field: ImportField, cell: string, advice: string) => `${IMPORT_COLUMNS[field].heading} “${cell}”: ${advice}`;

export type ImportValues = Partial<Record<ImportField, string>>;

/** One row of a list: what could be read, and what is wrong with the rest. */
export function readRow(fields: (ImportField | null)[], cells: string[]): { values: ImportValues; problems: string[] } {
  const values: ImportValues = {};
  const problems: string[] = [];
  fields.forEach((field, i) => {
    if (!field || !cells[i]) return;
    const { read, advice = "" } = IMPORT_COLUMNS[field].kind;
    const value = read(cells[i]);
    if (value === null) problems.push(cellProblem(field, cells[i], advice));
    else values[field] = value;
  });
  for (const field of NEEDED) if (!values[field]) problems.push(`${IMPORT_COLUMNS[field].heading} is missing.`);
  return { values, problems };
}
