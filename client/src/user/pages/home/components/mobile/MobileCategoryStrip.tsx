import { Link } from "react-router-dom";
import { FiGrid } from "react-icons/fi";
import { useCategories } from "../../../../features/categories/hooks/useCategories";
import { getCategoryIcon } from "../../../../../shared/utils/categoryIcons";

function MobileCategoryStrip() {
  const { data: categories, isLoading, error } = useCategories();
  const activeCategories =
    categories?.filter((category) => category.isActive) ?? [];

  if (error) {
    return (
      <section className="px-4 pb-5 text-sm text-red-400">
        Failed to load category shortcuts.
      </section>
    );
  }

  return (
    <section className="px-4 pb-5">
      <div
        className="
          flex
          gap-3
          overflow-x-auto
          pb-2
          scrollbar-hide
          snap-x
          snap-mandatory
        "
      >
        {isLoading
          ? Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="h-24 min-w-[92px] shrink-0 animate-pulse rounded-2xl border border-white/10 bg-white/5"
              />
            ))
          : activeCategories.map((category) => {
              const CategoryIcon = getCategoryIcon(category.icon);

              return (
                <Link
                  key={category._id}
                  to={`/categories/${category.slug}`}
                  className="
                    flex
                    min-w-[92px]
                    shrink-0
                    snap-start
                    flex-col
                    items-center
                    gap-2
                    rounded-2xl
                    border
                    border-white/10
                    bg-white/5
                    px-3
                    py-4
                    text-center
                    transition
                    active:scale-95
                    active:bg-white/10
                  "
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/5 text-violet-300">
                    <CategoryIcon size={22} />
                  </span>
                  <span className="max-w-28 truncate text-xs font-medium text-gray-300">
                    {category.name}
                  </span>
                </Link>
              );
            })}

        <Link
          to="/categories"
          className="
            flex
            min-w-[104px]
            shrink-0
            snap-start
            flex-col
            items-center
            gap-2
            rounded-2xl
            border
            border-violet-500/30
            bg-violet-500/10
            px-3
            py-4
            text-center
            transition
            active:scale-95
          "
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-500/10 text-violet-300">
            <FiGrid size={22} />
          </span>
          <span className="whitespace-nowrap text-xs font-medium text-violet-300">
            All Categories
          </span>
        </Link>
      </div>
    </section>
  );
}

export default MobileCategoryStrip;
