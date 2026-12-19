import type { components } from "@/types/openapi.gen";

type Version = Omit<components["schemas"]["UC21Version"], "pagination">;
const copy = {
  en: { title: "Official Participation List", version: "Version", count: "Participants", actor: "Confirmed by",
    date: "Confirmed at", sessions: "Sessions attended", empty: "This confirmed version has no participants." },
  vi: { title: "Danh sách tham gia chính thức", version: "Phiên bản", count: "Số người tham gia", actor: "Người xác nhận",
    date: "Thời điểm xác nhận", sessions: "Số buổi có mặt", empty: "Phiên bản đã xác nhận này không có người tham gia." },
};

function textLine(value: string) {
  // Standard Helvetica renders the fixture without a font asset. ActualText preserves Unicode for extraction.
  const visible = value.normalize("NFD").replace(/\p{Mark}/gu, "").replaceAll("đ", "d").replaceAll("Đ", "D")
    .replace(/[^ -~]/g, "?").replace(/[\\()]/g, "\\$&");
  const actual = value.split("").map(char => char.charCodeAt(0).toString(16).padStart(4, "0")).join("");
  return `0 -16 Td /Span << /ActualText <FEFF${actual}> >> BDC (${visible}) Tj EMC`;
}

/** Download the committed mock evidence. The real endpoint renders the production fonts and layout. */
export function mockParticipationPdf(snapshot: Version, language: keyof typeof copy) {
  const m = copy[language];
  const { version, participantCount, confirmedByName, confirmedAt } = snapshot.summary;
  const heading = [m.title, `${snapshot.title} (${snapshot.activityId})`, `${m.version} ${version} | ${m.count} ${participantCount}`,
    `${m.actor}: ${confirmedByName}`, `${m.date}: ${confirmedAt}`];
  const rows = snapshot.items.map(({ student, attendedCount, attendedSessionIds }) =>
    `${student.studentNumber}  ${student.studentName}  ${m.sessions}: ${attendedCount} (${attendedSessionIds.join(", ")})`);
  if (!rows.length) rows.push(m.empty);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const pages: string[] = [];
  for (let offset = 0; offset < rows.length; offset += 40) {
    const page = objects.length + 1;
    const stream = `BT /F1 11 Tf 45 798 Td\n${[...heading, ...rows.slice(offset, offset + 40)].map(textLine).join("\n")}\nET\n`;
    pages.push(`${page} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${page + 1} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${pages.join(" ")}] /Count ${pages.length} >>`;
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const size = objects.length + 1;
  return `${file}xref\n0 ${size}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Root 1 0 R /Size ${size} >>\nstartxref\n${file.length}\n%%EOF\n`;
}
