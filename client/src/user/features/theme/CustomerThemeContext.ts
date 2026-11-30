import { createContext, useContext } from "react";

export type CustomerTheme = "dark" | "light";

interface CustomerThemeContextValue {
  theme: CustomerTheme;
  toggleTheme: () => void;
}

export const CustomerThemeContext =
  createContext<CustomerThemeContextValue | null>(null);

export function useCustomerTheme(): CustomerThemeContextValue {
  const context = useContext(CustomerThemeContext);

  if (!context) {
    throw new Error(
      "useCustomerTheme must be used within CustomerThemeProvider."
    );
  }

  return context;
}
