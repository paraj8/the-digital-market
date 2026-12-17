import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import ProductTagInput from "./ProductTagInput";
import { parseTags } from "./tagUtils";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);

describe("parseTags", () => {
  it("parses comma-separated and newline-separated tags", () => {
    expect(parseTags(" phone, laptop,\ncomputer,, ")).toEqual([
      "phone",
      "laptop",
      "computer",
    ]);
  });

  it("preserves meaningful spaces and prevents case-insensitive duplicates", () => {
    expect(parseTags("courier bags, Packaging Materials, PHONE", ["phone"])).toEqual([
      "phone",
      "courier bags",
      "Packaging Materials",
    ]);
  });

  it("preserves existing tags and ignores empty values", () => {
    expect(parseTags(",,,", ["Existing"])).toEqual(["Existing"]);
  });
});

describe("ProductTagInput", () => {
  it("adds on Enter and never submits a parent form", () => {
    const onSubmit = vi.fn();
    const onChange = vi.fn();

    render(
      <form onSubmit={onSubmit}>
        <ProductTagInput tags={[]} onChange={onChange} />
      </form>
    );

    const input = screen.getByPlaceholderText("Type a tag...");
    fireEvent.change(input, { target: { value: "courier bags" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith(["courier bags"]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("parses pasted comma-separated tags and removes chips", () => {
    const onChange = vi.fn();
    render(<ProductTagInput tags={["phone", "laptop"]} onChange={onChange} />);

    const laptopRemove = screen.getByRole("button", { name: "Remove laptop" });
    fireEvent.click(laptopRemove);
    expect(onChange).toHaveBeenCalledWith(["phone"]);

    const input = screen.getByPlaceholderText("Type a tag...");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "computer, packaging materials",
      },
    });
    expect(onChange).toHaveBeenCalledWith([
      "phone",
      "laptop",
      "computer",
      "packaging materials",
    ]);
  });
});
