import { afterEach, describe, expect, it, vi } from "vitest";
import { fileNameFromDisposition, saveDownloadedFile } from "@/libs/downloadFile";

describe("fileNameFromDisposition", () => {
  it("reads quoted, bare and encoded names", () => {
    expect(fileNameFromDisposition('attachment; filename="activity-report-activities.csv"', "x.csv")).toBe("activity-report-activities.csv");
    expect(fileNameFromDisposition("attachment; filename=report.pdf", "x.pdf")).toBe("report.pdf");
    expect(fileNameFromDisposition("attachment; filename*=UTF-8''b%C3%A1o%20c%C3%A1o.csv", "x.csv")).toBe("báo cáo.csv");
  });

  it("falls back for a missing header or an unsafe name", () => {
    expect(fileNameFromDisposition(null, "fallback.csv")).toBe("fallback.csv");
    expect(fileNameFromDisposition("attachment", "fallback.csv")).toBe("fallback.csv");
    expect(fileNameFromDisposition('attachment; filename="../../etc/passwd"', "fallback.csv")).toBe("passwd");
    expect(fileNameFromDisposition('attachment; filename=".."', "fallback.csv")).toBe("fallback.csv");
    expect(fileNameFromDisposition("attachment; filename*=UTF-8''%E0%A4%A", "fallback.csv")).toBe("fallback.csv");
  });
});

describe("saveDownloadedFile", () => {
  afterEach(() => vi.restoreAllMocks());

  it("clicks a temporary link with the server's file name and cleans up", () => {
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const name = saveDownloadedFile(
      { data: new Blob(["a"]), headers: new Headers({ "Content-Disposition": 'attachment; filename="r.csv"' }) },
      "fallback.csv",
    );
    expect(name).toBe("r.csv");
    expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector("a[download]")).toBeNull();
  });
});
