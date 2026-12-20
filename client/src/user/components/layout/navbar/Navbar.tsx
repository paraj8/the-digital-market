import { FiMenu, FiMoon, FiSun } from "react-icons/fi";

import Logo from "./Logo";
import SearchBar from "./SearchBar";
import NavActions from "./NavActions";
import MobileSearch from "./MobileSearch";
import { useCustomerTheme } from "../../../features/theme/CustomerThemeContext";

interface Props {
  onMenuClick: () => void;
}

function Navbar({ onMenuClick }: Props) {
  const { theme, toggleTheme } = useCustomerTheme();

  return (
    <header
      className="
        sticky top-0 z-50
        border-b border-white/10
        bg-[#0B0F19]/90
        backdrop-blur-xl
      "
    >
      <div
        className="
          mx-auto
          flex h-14
          md:h-16
          max-w-[1600px]
          items-center
          gap-0
          min-[300px]:gap-3
          px-0
          min-[300px]:px-2
          md:gap-4
          md:px-4
          lg:px-6
        "
      >
        {/* Menu Button */}

        <button
          className="
            flex h-8 w-8 min-[300px]:h-10 min-[300px]:w-10
            items-center
            justify-center
            rounded-xl
            hover:bg-white/10
            transition
          "
          onClick={onMenuClick}
        >
          <FiMenu size={22} />
        </button>

        <Logo />

        <div className="hidden flex-1 md:flex">
          <SearchBar />
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-pressed={theme === "light"}
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          className="customer-theme-toggle inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 min-[300px]:h-10 min-[300px]:w-10"
        >
          {theme === "dark" ? <FiSun size={19} /> : <FiMoon size={19} />}
        </button>

        <div className="ml-auto">
          <NavActions />
        </div>
      </div>

      <MobileSearch />
    </header>
  );
}

export default Navbar;