import { render, screen } from "@testing-library/react";
import { PencilSimpleIcon } from "@phosphor-icons/react";
import { describe, expect, it } from "vitest";
import { IconButton } from "./IconButton";

describe("IconButton", () => {
  it("renders an icon-only button named and tooltipped by its label", () => {
    render(<IconButton label="Edit MATH101" icon={PencilSimpleIcon} onClick={() => undefined} />);

    const button = screen.getByRole("button", { name: "Edit MATH101" });
    expect(button).toHaveAttribute("title", "Edit MATH101");
    expect(button.querySelector("svg")).toBeInTheDocument();
    expect(button).not.toHaveTextContent("Edit");
  });

  it("forwards clicks and supports a pending state", () => {
    let clicked = false;
    const { rerender } = render(<IconButton label="Remove MATH101" icon={PencilSimpleIcon} onClick={() => (clicked = true)} />);

    screen.getByRole("button", { name: "Remove MATH101" }).click();
    expect(clicked).toBe(true);

    rerender(<IconButton label="Remove MATH101" icon={PencilSimpleIcon} isLoading />);
    expect(screen.getByRole("button", { name: "Remove MATH101" })).toBeDisabled();
  });
});
