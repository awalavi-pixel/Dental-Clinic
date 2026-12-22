import "server-only";
import path from "node:path";
import { Children, type PropsWithChildren } from "react";
import { Font, Image, Page, Path, StyleSheet, Svg, Text as PdfText, View, type TextProps, type ViewProps } from "@react-pdf/renderer";
import { TOOTH_PATH } from "@/components/brand";
import { printable, startsInUrdu } from "@/lib/print-text";
import { fullAddress } from "@/lib/settings";
import type { DocumentSettings } from "../services/settings";

/**
 * Letterhead, footer, text and shared styles of the clinic's printed documents.
 * Separators are joined with single spaces: react-pdf treats a run of spaces as part of the word
 * before it and hyphenates there.
 */

// Helvetica is one of the PDF's standard fonts and has no Urdu letters; those come from Vazirmatn.
const FONTS = path.join(process.cwd(), "src/server/pdf/fonts");
Font.register({ family: "Vazirmatn", src: path.join(FONTS, "vazirmatn-regular.woff") });
Font.register({ family: "Vazirmatn-Bold", src: path.join(FONTS, "vazirmatn-bold.woff") });
export const REGULAR = ["Helvetica", "Vazirmatn"];
export const BOLD = ["Helvetica-Bold", "Vazirmatn-Bold"];

export const SEPARATOR = " | ";

export const NAVY = "#14283F";
export const BLUE = "#3979B9";
export const TEXT = "#202938";
export const MUTED = "#64748B";
export const LINE = "#E2E8F0";
export const DANGER = "#B42318";

export const base = StyleSheet.create({
  // No lineHeight on the page: react-pdf resolves an inherited lineHeight a second time when it lays out
  // the page numbers, multiplying it by the font size again, and the numbers drop off the page.
  page: { paddingTop: 36, paddingBottom: 56, paddingHorizontal: 40, fontFamily: REGULAR, fontSize: 9.5, color: TEXT },
  pageA5: { paddingHorizontal: 32 },
  // A unitless lineHeight is resolved against the element's own fontSize and inherited as an absolute size,
  // so the body sets both and larger text sets its own lineHeight.
  body: { fontSize: 9.5, lineHeight: 1.35 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  // The brand takes the space the title leaves and wraps there, so a long clinic name never runs under the title.
  brand: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 12 },
  brandText: { flex: 1 },
  logo: { height: 34, maxWidth: 96, objectFit: "contain", objectPosition: "left" },
  titleBlock: { flexShrink: 0, alignItems: "flex-end" },
  clinicName: { fontFamily: BOLD, fontSize: 15, lineHeight: 1.2, color: NAVY, letterSpacing: 0.6 },
  tagline: { fontSize: 8.5, color: MUTED, marginTop: 1 },
  docTitle: { fontFamily: BOLD, fontSize: 18, lineHeight: 1.2, color: NAVY, letterSpacing: 2 },
  docTitleCompact: { fontSize: 13, letterSpacing: 1.2 },
  docNumber: { fontSize: 10, marginTop: 2 },
  contact: { fontSize: 8.5, color: MUTED, marginTop: 10, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: LINE },
  columns: { flexDirection: "row", gap: 24, marginTop: 14 },
  column: { flex: 1 },
  label: { fontSize: 7.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 3 },
  strong: { fontFamily: BOLD },
  urdu: { direction: "rtl", textAlign: "left" },
  detailRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 1.5 },
  section: { marginTop: 18 },
  note: { marginTop: 4, padding: 8, backgroundColor: "#F8FAFC", borderRadius: 3, fontSize: 8.5, color: MUTED },
  banner: { marginTop: 12, padding: 8, borderWidth: 1, borderColor: DANGER, color: DANGER, borderRadius: 3, fontFamily: BOLD, textAlign: "center" },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 7.5, color: MUTED, borderTopWidth: 1, borderTopColor: LINE, paddingTop: 6 },
  footerA5: { left: 32, right: 32 },
});

/**
 * Text with only the characters the fonts have, which reads from right to left when it is in Urdu. It stays at
 * the left margin like the text around it. The documents use this instead of react-pdf's own.
 */
export function Text({ children, style, ...props }: PropsWithChildren<TextProps>) {
  const isUrdu = typeof children === "string" && startsInUrdu(children);
  return (
    <PdfText {...props} style={isUrdu ? [base.urdu, style] : style}>
      {Children.map(children, (child) => (typeof child === "string" ? printable(child) : child))}
    </PdfText>
  );
}

/** Notes and advice as they were typed: every line starts at the margin of its language. */
export function Written({ children, style }: { children: string; style?: ViewProps["style"] }) {
  return (
    <View style={style}>
      {children.split("\n").map((line, i) => (
        <Text key={i} style={{ textAlign: startsInUrdu(line) ? "right" : "left" }}>
          {line || " "}
        </Text>
      ))}
    </View>
  );
}

/**
 * Clinic name, tagline and contact line, with the document's title, number and status on the right.
 * `compact` sets a smaller title for A5 pages.
 */
export function Letterhead({
  settings,
  title,
  number,
  status,
  statusTone = "blue",
  compact = false,
}: {
  settings: DocumentSettings;
  title: string;
  number: string;
  status?: string;
  statusTone?: "blue" | "red";
  compact?: boolean;
}) {
  const contact = [fullAddress(settings), settings.phone, settings.email, settings.website].filter(Boolean).join(SEPARATOR);
  return (
    <View>
      <View style={base.header}>
        <View style={base.brand}>
          {settings.logo ? (
            // eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt property
            <Image src={{ data: Buffer.from(settings.logo), format: "png" }} style={base.logo} />
          ) : (
            <Svg width={30} height={30} viewBox="0 0 24 24">
              <Path d={TOOTH_PATH} stroke={BLUE} strokeWidth={1.6} strokeLinejoin="round" fill="none" />
            </Svg>
          )}
          <View style={base.brandText}>
            <Text style={base.clinicName}>{settings.name}</Text>
            {settings.tagline && <Text style={base.tagline}>{settings.tagline}</Text>}
          </View>
        </View>
        <View style={base.titleBlock}>
          <Text style={compact ? [base.docTitle, base.docTitleCompact] : base.docTitle}>{title}</Text>
          <Text style={base.docNumber}>{number}</Text>
          {status && <Text style={{ ...base.docNumber, fontFamily: BOLD, color: statusTone === "red" ? DANGER : BLUE }}>{status}</Text>}
        </View>
      </View>
      <Text style={base.contact}>{contact}</Text>
    </View>
  );
}

/** A page of a clinic document: its body, and the footer text with page numbers on every page. */
export function DocumentPage({ size, footer, children }: { size: "A4" | "A5"; footer: string; children: React.ReactNode }) {
  const a5 = size === "A5";
  return (
    <Page size={size} style={a5 ? [base.page, base.pageA5] : base.page}>
      <View style={base.body}>{children}</View>
      <View style={a5 ? [base.footer, base.footerA5] : base.footer} fixed>
        <Text>{footer}</Text>
        <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </View>
    </Page>
  );
}

export function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={base.detailRow}>
      <Text style={{ color: MUTED }}>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}
