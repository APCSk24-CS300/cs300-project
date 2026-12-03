import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "../../../../tests/test-utils";
import { calendarExportFileFixture, calendarExportStateFixtures } from "../mocks/calendarFixtures";
import { saveDownloadedFile } from "@/libs/downloadFile";
import { CalendarExportButton } from "./CalendarExportButton";

vi.mock("@/libs/downloadFile", () => ({
  saveDownloadedFile: vi.fn(),
}));

const saveMock = vi.mocked(saveDownloadedFile);

function renderButton(exportCalendar: (signal?: AbortSignal) => Promise<ReturnType<typeof calendarExportFileFixture>>) {
  const service = { exportCalendar };
  return render(<CalendarExportButton service={service} />);
}

beforeEach(() => {
  saveMock.mockReset();
  saveMock.mockImplementation((_file, fallbackName) => fallbackName);
});

describe("CalendarExportButton", () => {
  it("shows a pending state and suppresses duplicate requests", async () => {
    let resolveExport!: (file: ReturnType<typeof calendarExportFileFixture>) => void;
    const exportCalendar = vi.fn(() => new Promise<ReturnType<typeof calendarExportFileFixture>>((resolve) => {
      resolveExport = resolve;
    }));
    const user = userEvent.setup();
    renderButton(exportCalendar);

    await user.click(screen.getByRole("button", { name: "Export calendar" }));
    expect(screen.getByRole("button", { name: "Preparing calendar…" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Preparing calendar…" }));
    expect(exportCalendar).toHaveBeenCalledOnce();

    resolveExport(calendarExportFileFixture());
    expect(await screen.findByRole("status")).toHaveTextContent("myHCMUS-calendar.ics was downloaded.");
  });

  it("downloads a valid calendar file and reports success", async () => {
    const user = userEvent.setup();
    renderButton(vi.fn().mockResolvedValue(calendarExportFileFixture()));

    await user.click(screen.getByRole("button", { name: "Export calendar" }));

    expect(await screen.findByRole("status")).toHaveTextContent("myHCMUS-calendar.ics was downloaded.");
    expect(saveMock).toHaveBeenCalledOnce();
  });

  it("downloads a valid empty calendar and explains that there were no Confirmed entries", async () => {
    const user = userEvent.setup();
    const file = calendarExportStateFixtures.emptyDownloaded.file;
    renderButton(vi.fn().mockResolvedValue(file));

    await user.click(screen.getByRole("button", { name: "Export calendar" }));

    expect(await screen.findByRole("status")).toHaveTextContent(/no confirmed activities/i);
    expect(saveMock).toHaveBeenCalledOnce();
  });

  it("cancels an in-flight export without saving a file", async () => {
    const user = userEvent.setup();
    const exportCalendar = vi.fn((signal?: AbortSignal) =>
      new Promise<ReturnType<typeof calendarExportFileFixture>>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      }),
    );
    renderButton(exportCalendar);

    await user.click(screen.getByRole("button", { name: "Export calendar" }));
    await user.click(screen.getByRole("button", { name: "Cancel export" }));

    expect(await screen.findByRole("button", { name: "Export calendar" })).toBeEnabled();
    expect(await screen.findByRole("status")).toHaveTextContent("Calendar export cancelled.");
    expect(exportCalendar.mock.calls[0]?.[0]?.aborted).toBe(true);
    expect(saveMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reports a blocked browser download and allows retry", async () => {
    const user = userEvent.setup();
    saveMock.mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    const exportCalendar = vi.fn().mockResolvedValue(calendarExportFileFixture());
    renderButton(exportCalendar);

    await user.click(screen.getByRole("button", { name: "Export calendar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The browser blocked the calendar download.");
    expect(saveMock).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("status")).toHaveTextContent("myHCMUS-calendar.ics was downloaded.");
    expect(exportCalendar).toHaveBeenCalledTimes(2);
  });

  it("shows a retryable generation error without saving a partial file", async () => {
    const user = userEvent.setup();
    const exportCalendar = vi.fn()
      .mockRejectedValueOnce(new Error("Calendar export unavailable"))
      .mockResolvedValueOnce(calendarExportFileFixture());
    renderButton(exportCalendar);

    await user.click(screen.getByRole("button", { name: "Export calendar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Calendar export unavailable");
    expect(saveMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("status")).toHaveTextContent("myHCMUS-calendar.ics was downloaded.");
    expect(exportCalendar).toHaveBeenCalledTimes(2);
  });
});
