import {
  useCallback,
  useMemo,
  useState,
} from "react";
import {
  CustomerThemeContext,
  type CustomerTheme,
} from "./CustomerThemeContext";
import { Outlet } from "react-router-dom";

const THEME_STORAGE_KEY = "tdm-customer-theme";

const readStoredTheme = (): CustomerTheme => {
  if (typeof window === "undefined") {
    return "dark";
  }

  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "light"
      ? "light"
      : "dark";
  } catch (error) {
    console.error("Unable to read the customer theme preference.", error);
    return "dark";
  }
};

export function CustomerThemeProvider() {
  const [theme, setTheme] = useState<CustomerTheme>(readStoredTheme);

  const toggleTheme = useCallback(() => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch (error) {
      console.error("Unable to save the customer theme preference.", error);
    }
  }, [theme]);

  const contextValue = useMemo(
    () => ({ theme, toggleTheme }),
    [theme, toggleTheme]
  );

  return (
    <CustomerThemeContext.Provider value={contextValue}>
      <div className="customer-theme-root" data-customer-theme={theme}>
        <Outlet />
      </div>
    </CustomerThemeContext.Provider>
  );
}
