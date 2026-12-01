import {
  useState,
} from "react";
import {
  FiHome,
  FiGrid,
  FiPackage,
  FiTag,
  FiZap,
  FiStar,
  FiHelpCircle,
  FiChevronDown,
} from "react-icons/fi";

import { useNavigate } from "react-router-dom";

import Logo from "../navbar/Logo";
import { useCategories } from "../../../features/categories/hooks/useCategories";
import { getCategoryIcon } from "../../../../shared/utils/categoryIcons";

const links = [
  {
    icon: <FiHome />,
    label: "Home",
    path: "/",
  },
  {
    icon: <FiPackage />,
    label: "Products",
    path: "/products",
  },
  {
    icon: <FiTag />,
    label: "Brands",
    path: "/products",
  },
  {
    icon: <FiZap />,
    label: "Deals",
    path: "/products?deal=true",
  },
  {
    icon: <FiStar />,
    label: "New Arrivals",
    path: "/products?sort=newest",
  },
];

interface Props {
  onClose: () => void;
}

function SidebarContent({ onClose }: Props) {
  const navigate = useNavigate();
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const {
    data: categories,
    isLoading: categoriesLoading,
    error: categoriesError,
  } = useCategories(categoriesOpen);

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex ml-3 justify-between border-b border-white/10 p-5">
        <Logo theme="dark" />
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto p-3">
        {links.map((item) => (
          <button
            key={item.label}
            onClick={() => {
              navigate(item.path);
              onClose();
            }}
            className="
              mb-2
              flex
              w-full
              items-center
              gap-3
              rounded-xl
              px-4
              py-3
              text-left
              transition
              hover:bg-white/10
              hover:text-violet-400
            "
          >
            <span className="text-lg">
              {item.icon}
            </span>

            <span className="font-medium">
              {item.label}
            </span>
          </button>
        ))}

        <button
          type="button"
          aria-expanded={categoriesOpen}
          onClick={() => setCategoriesOpen((open) => !open)}
          className="
            mb-2
            flex
            w-full
            items-center
            gap-3
            rounded-xl
            px-4
            py-3
            text-left
            transition
            hover:bg-white/10
            hover:text-violet-400
          "
        >
          <FiGrid className="text-lg" />
          <span className="flex-1 font-medium">Categories</span>
          <FiChevronDown
            className={`transition-transform ${categoriesOpen ? "rotate-180" : ""}`}
          />
        </button>

        {categoriesOpen && (
          <div className="mb-3 ml-5 border-l border-white/10 pl-3">
            <button
              type="button"
              onClick={() => {
                navigate("/categories");
                onClose();
              }}
              className="
                mb-1
                block
                w-full
                rounded-lg
                px-3
                py-2
                text-left
                text-sm
                font-semibold
                text-violet-300
                transition
                hover:bg-white/10
              "
            >
              All Categories
            </button>
            {categoriesLoading && (
              <p className="px-3 py-2 text-sm text-slate-400">
                Loading categories...
              </p>
            )}
            {categoriesError && (
              <p className="px-3 py-2 text-sm text-red-400">
                Failed to load categories.
              </p>
            )}
            {categories
              ?.filter((category) => category.isActive)
              .map((category) => {
                const CategoryIcon = getCategoryIcon(category.icon);

                return (
                <button
                  key={category._id}
                  type="button"
                  onClick={() => {
                    navigate(`/categories/${category.slug}`);
                    onClose();
                  }}
                  className="
                    mb-1
                    block
                    w-full
                    truncate
                    rounded-lg
                    px-3
                    py-2
                    text-left
                    text-sm
                    text-slate-300
                    transition
                    hover:bg-white/10
                    hover:text-violet-300
                  "
                >
                  <CategoryIcon
                    aria-hidden="true"
                    className="mr-2 inline-block align-middle"
                  />
                  {category.name}
                </button>
                );
              })}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-white/10 p-3">
        <button
          className="
            flex
            w-full
            items-center
            gap-3
            rounded-xl
            px-4
            py-3
            transition
            hover:bg-white/10
          "
        >
          <FiHelpCircle />

          <span>Help Center</span>
        </button>
      </div>
    </div>
  );
}

export default SidebarContent;