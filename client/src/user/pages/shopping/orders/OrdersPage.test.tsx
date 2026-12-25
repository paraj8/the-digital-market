import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OrderSummary } from "../../../features/orders/api/orderApi";
import { useOrders } from "../../../features/orders/hooks/useOrders";
import OrdersPage from "./OrdersPage";

vi.mock("../../../features/orders/hooks/useOrders", () => ({
  useOrders: vi.fn(),
}));

const orders: OrderSummary[] = [
  {
    _id: "64b10000abc00000c0000001",
    items: [
      {
        product: "controller",
        title: "Wireless Game Controller",
        image: "",
        price: 2500,
        quantity: 1,
        subtotal: 2500,
      },
    ],
    totalAmount: 2500,
    checkoutMode: "cart",
    orderStatus: "shipped",
    paymentStatus: "paid",
    paymentMethod: "CashFree",
    createdAt: "2026-01-02T00:00:00.000Z",
  },
  {
    _id: "64b10000abc00000c0000002",
    items: [
      {
        product: "headphones",
        title: "Wireless Headphones",
        image: "",
        price: 1800,
        quantity: 1,
        subtotal: 1800,
      },
    ],
    totalAmount: 1800,
    checkoutMode: "cart",
    orderStatus: "delivered",
    paymentStatus: "paid",
    paymentMethod: "Razorpay",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    _id: "64b10000abc00000c0000003",
    items: [
      {
        product: "keyboard",
        title: "Compact Keyboard",
        image: "",
        price: 900,
        quantity: 1,
        subtotal: 900,
      },
    ],
    totalAmount: 900,
    checkoutMode: "cart",
    orderStatus: "cancelled",
    paymentStatus: "refunded",
    paymentMethod: "CashFree",
    createdAt: "2025-12-30T00:00:00.000Z",
  },
  {
    _id: "64b10000abc00000c0000004",
    items: [
      {
        product: "headset",
        title: "Wireless gaming headset",
        image: "",
        price: 1399,
        quantity: 1,
        subtotal: 1399,
      },
      {
        product: "keyboard",
        title: "Mechanical keyboard",
        image: "",
        price: 2200,
        quantity: 2,
        subtotal: 4400,
      },
      {
        product: "cable",
        title: "USB-C charging cable",
        image: "",
        price: 299,
        quantity: 1,
        subtotal: 299,
      },
      {
        product: "desk-mat",
        title: "Desk mat",
        image: "",
        price: 499,
        quantity: 1,
        subtotal: 499,
      },
    ],
    totalAmount: 6597,
    checkoutMode: "cart",
    orderStatus: "delivered",
    paymentStatus: "paid",
    paymentMethod: "Razorpay",
    createdAt: "2025-12-29T00:00:00.000Z",
  },
];

const renderOrdersPage = () =>
  render(
    <MemoryRouter>
      <OrdersPage />
    </MemoryRouter>,
  );

describe("OrdersPage", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.mocked(useOrders).mockReturnValue({
      data: orders,
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useOrders>);
  });

  it("filters statuses over the complete order result and keeps full IDs for navigation", () => {
    renderOrdersPage();

    fireEvent.click(screen.getByRole("button", { name: "Filter orders" }));
    fireEvent.click(screen.getByRole("button", { name: "Delivered" }));

    expect(screen.getByText("Wireless Headphones")).toBeTruthy();
    expect(screen.queryByText("Wireless Game Controller")).toBeNull();
    expect(
      screen.getByRole("link", { name: "View #C0000002, delivered" }).getAttribute("href"),
    ).toBe("/orders/64b10000abc00000c0000002");
  });

  it("searches the full order history by product name", () => {
    renderOrdersPage();

    fireEvent.click(screen.getByRole("button", { name: "Search orders" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search order history" }), {
      target: { value: "keyboard" },
    });

    expect(screen.getByText("Compact Keyboard")).toBeTruthy();
    expect(screen.queryByText("Wireless Headphones")).toBeNull();
  });

  it("shows a three-image gallery and the remaining product count", () => {
    renderOrdersPage();

    expect(screen.getByLabelText("4 product images")).toBeTruthy();
    expect(screen.getByText("+1")).toBeTruthy();
    expect(screen.getByText("5 items · 4 products")).toBeTruthy();
  });

  it("shows the empty state when the complete order history is empty", () => {
    vi.mocked(useOrders).mockReturnValue({
      data: [] as OrderSummary[],
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useOrders>);

    renderOrdersPage();

    expect(screen.getByText("No orders yet")).toBeTruthy();
    expect(screen.getByText("0 orders")).toBeTruthy();
  });
});
