import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import ProductRating from "./ProductRating";

afterEach(cleanup);

function getStarFills(element: HTMLElement) {
  return Array.from(
    element.querySelectorAll<HTMLElement>("[data-star-fill]")
  ).map((star) => star.dataset.starFill);
}

describe("ProductRating", () => {
  it("shows a labelled 4.5 default with four full stars and one half star", () => {
    render(<ProductRating ratingsAverage={null} ratingsCount={0} />);

    const rating = screen.getByRole("img", {
      name: "4.5 out of 5 stars. Default score; not yet reviewed.",
    });

    expect(
      screen.getByText("4.5/5 · Default score · Not yet reviewed")
    ).toBeTruthy();
    expect(getStarFills(rating)).toEqual([
      "full",
      "full",
      "full",
      "full",
      "half",
    ]);
  });

  it.each([
    { ratingsAverage: undefined, ratingsCount: undefined },
    { ratingsAverage: "", ratingsCount: "" },
    { ratingsAverage: 4.9, ratingsCount: 0 },
  ])("uses the default for empty rating data: %o", (ratingData) => {
    render(<ProductRating {...ratingData} />);

    expect(
      screen.getByText("4.5/5 · Default score · Not yet reviewed")
    ).toBeTruthy();
  });

  it("shows a genuine low rating and its real review count", () => {
    render(<ProductRating ratingsAverage={2.3} ratingsCount={7} />);

    expect(screen.getByText("2.3/5 · 7 reviews")).toBeTruthy();
    expect(
      screen.queryByText("Default score · Not yet reviewed")
    ).toBeNull();
    expect(
      getStarFills(
        screen.getByRole("img", { name: "2.3 out of 5 stars; 7 reviews" })
      )
    ).toEqual(["full", "full", "half", "empty", "empty"]);
  });

  it("never substitutes a default when a review count exists but its average is missing", () => {
    render(<ProductRating ratingsAverage={null} ratingsCount={2} />);

    expect(screen.getByText("Rating unavailable · 2 reviews")).toBeTruthy();
    expect(
      screen.queryByText("4.5/5 · Default score · Not yet reviewed")
    ).toBeNull();
    expect(
      getStarFills(
        screen.getByRole("img", {
          name: "Rating unavailable; 2 reviews",
        })
      )
    ).toEqual(["empty", "empty", "empty", "empty", "empty"]);
  });

  it("replaces the default presentation when genuine ratings appear", () => {
    const { rerender } = render(
      <ProductRating ratingsAverage={0} ratingsCount={0} />
    );

    expect(
      screen.getByText("4.5/5 · Default score · Not yet reviewed")
    ).toBeTruthy();

    rerender(<ProductRating ratingsAverage={3.6} ratingsCount={1} />);

    expect(screen.getByText("3.6/5 · 1 review")).toBeTruthy();
    expect(
      screen.queryByText("4.5/5 · Default score · Not yet reviewed")
    ).toBeNull();
  });
});
