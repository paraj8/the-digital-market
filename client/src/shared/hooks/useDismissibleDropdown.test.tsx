import { useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import useDismissibleDropdown from "./useDismissibleDropdown";

afterEach(cleanup);

function DropdownHarness() {
  const [open, setOpen] = useState(false);
  const { triggerRef, dropdownRef } = useDismissibleDropdown<
    HTMLButtonElement,
    HTMLDivElement
  >(open, () => setOpen(false));
  const location = useLocation();

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
      >
        Toggle dropdown
      </button>
      {open && (
        <div ref={dropdownRef}>
          <button type="button">Internal control</button>
        </div>
      )}
      <button type="button">Outside target</button>
      <Link to="/next">Navigate</Link>
      <output>{location.pathname}</output>
    </>
  );
}

function renderHarness() {
  return render(
    <MemoryRouter initialEntries={["/start"]}>
      <DropdownHarness />
    </MemoryRouter>
  );
}

describe("useDismissibleDropdown", () => {
  it("opens and closes from the trigger and ignores pointer interaction inside", () => {
    renderHarness();
    const trigger = screen.getByRole("button", { name: "Toggle dropdown" });

    fireEvent.click(trigger);
    expect(screen.getByRole("button", { name: "Internal control" })).toBeTruthy();

    fireEvent.pointerDown(screen.getByRole("button", { name: "Internal control" }));
    expect(screen.getByRole("button", { name: "Internal control" })).toBeTruthy();

    fireEvent.click(trigger);
    expect(screen.queryByRole("button", { name: "Internal control" })).toBeNull();
  });

  it("dismisses on outside mouse or touch pointer interaction", () => {
    renderHarness();
    fireEvent.click(screen.getByRole("button", { name: "Toggle dropdown" }));

    fireEvent.pointerDown(screen.getByRole("button", { name: "Outside target" }), {
      pointerType: "touch",
    });
    expect(screen.queryByRole("button", { name: "Internal control" })).toBeNull();
  });

  it("dismisses on Escape and restores focus to the trigger", () => {
    renderHarness();
    const trigger = screen.getByRole("button", { name: "Toggle dropdown" });

    fireEvent.click(trigger);
    screen.getByRole("button", { name: "Internal control" }).focus();
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("button", { name: "Internal control" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes after route navigation", () => {
    renderHarness();
    fireEvent.click(screen.getByRole("button", { name: "Toggle dropdown" }));
    fireEvent.click(screen.getByRole("link", { name: "Navigate" }));

    expect(screen.getByText("/next")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Internal control" })).toBeNull();
  });

  it("removes its document listeners when closed or unmounted", () => {
    const addListener = vi.spyOn(document, "addEventListener");
    const removeListener = vi.spyOn(document, "removeEventListener");
    const { unmount } = renderHarness();

    fireEvent.click(screen.getByRole("button", { name: "Toggle dropdown" }));
    const pointerListeners = addListener.mock.calls.filter(
      ([type]) => type === "pointerdown"
    );
    const keyListeners = addListener.mock.calls.filter(
      ([type]) => type === "keydown"
    );
    expect(pointerListeners).toHaveLength(1);
    expect(keyListeners).toHaveLength(1);

    unmount();
    expect(
      removeListener.mock.calls.filter(([type]) => type === "pointerdown")
    ).toHaveLength(1);
    expect(
      removeListener.mock.calls.filter(([type]) => type === "keydown")
    ).toHaveLength(1);

    addListener.mockRestore();
    removeListener.mockRestore();
  });
});
