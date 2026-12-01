import { Link } from "react-router-dom";
import { FiGrid } from "react-icons/fi";
import { useCategories } from "../../../../features/categories/hooks/useCategories";
import { getCategoryIcon } from "../../../../../shared/utils/categoryIcons";

function CategoryStrip() {
  const { data: categories, isLoading, error } = useCategories();
  const activeCategories =
    categories?.filter((category) => category.isActive) ?? [];

  if (error) {
    return (
      <section className="px-4 pb-6 text-sm text-red-400 lg:px-6">
        Failed to load category shortcuts.
      </section>
    );
  }

  return (
    <section className="px-4 pb-6 lg:px-6">
      <div
        className="
          grid
          grid-cols-2
          gap-4
          sm:grid-cols-3
          lg:grid-cols-6
        "
      >
        {isLoading
          ? Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className="h-24 animate-pulse rounded-2xl border border-white/10 bg-white/5"
              />
            ))
          : activeCategories.map((category) => {
              const CategoryIcon = getCategoryIcon(category.icon);

              return (
                <Link
                  key={category._id}
                  to={`/categories/${category.slug}`}
                  className="
                    rounded-2xl
                    border border-white/10
                    bg-white/5
                    p-5
                    transition
                    hover:border-violet-500/50
                    hover:bg-white/10
                  "
                >
                  <div className="flex flex-col items-center gap-3 text-center">
                    <CategoryIcon size={28} className="text-violet-300" />
                    <span className="font-medium">{category.name}</span>
                  </div>
                </Link>
              );
            })}

        <Link
          to="/categories"
          className="
            rounded-2xl
            border border-violet-500/30
            bg-violet-500/10
            p-5
            transition
            hover:border-violet-400
            hover:bg-violet-500/15
          "
        >
          <div className="flex flex-col items-center gap-3 text-center">
            <FiGrid size={28} className="text-violet-300" />
            <span className="font-medium">All Categories</span>
          </div>
        </Link>
      </div>
    </section>
  );
}

export default CategoryStrip;
