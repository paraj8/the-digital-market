import {
  FaBox,
  FaCouch,
  FaGem,
  FaGlasses,
  FaHouse,
  FaLaptop,
  FaLightbulb,
  FaShirt,
  FaTruck,
} from "react-icons/fa6";
import {
  FiBriefcase,
  FiCamera,
  FiCloud,
  FiCpu,
  FiDownload,
  FiGift,
  FiGrid,
  FiHeadphones,
  FiHome,
  FiMonitor,
  FiPackage,
  FiShoppingBag,
  FiSmartphone,
  FiWatch,
} from "react-icons/fi";
import type { IconType } from "react-icons";

export interface CategoryIconOption {
  id: string;
  label: string;
  Icon: IconType;
}

export const DEFAULT_CATEGORY_ICON = "grid";

export const CATEGORY_ICON_OPTIONS: CategoryIconOption[] = [
  { id: "grid", label: "General", Icon: FiGrid },
  { id: "smartphone", label: "Smartphone", Icon: FiSmartphone },
  { id: "laptop", label: "Laptop", Icon: FaLaptop },
  { id: "monitor", label: "Monitor", Icon: FiMonitor },
  { id: "headphones", label: "Headphones", Icon: FiHeadphones },
  { id: "shirt", label: "Shirt", Icon: FaShirt },
  { id: "shopping-bag", label: "Shopping Bag", Icon: FiShoppingBag },
  { id: "watch", label: "Watch", Icon: FiWatch },
  { id: "package", label: "Package", Icon: FiPackage },
  { id: "box", label: "Box", Icon: FaBox },
  { id: "truck", label: "Truck", Icon: FaTruck },
  { id: "download", label: "Download", Icon: FiDownload },
  { id: "cloud", label: "Cloud", Icon: FiCloud },
  { id: "gem", label: "Gem", Icon: FaGem },
  { id: "glasses", label: "Glasses", Icon: FaGlasses },
  { id: "home", label: "House", Icon: FaHouse },
  { id: "home-outline", label: "Home", Icon: FiHome },
  { id: "sofa", label: "Sofa", Icon: FaCouch },
  { id: "lamp", label: "Lamp", Icon: FaLightbulb },
  { id: "camera", label: "Camera", Icon: FiCamera },
  { id: "gift", label: "Gift", Icon: FiGift },
  { id: "cpu", label: "Computer Chip", Icon: FiCpu },
  { id: "briefcase", label: "Briefcase", Icon: FiBriefcase },
];

export const getCategoryIconOption = (
  iconId?: string
): CategoryIconOption =>
  CATEGORY_ICON_OPTIONS.find((option) => option.id === iconId) ??
  CATEGORY_ICON_OPTIONS[0];

export const getCategoryIcon = (iconId?: string): IconType =>
  getCategoryIconOption(iconId).Icon;
