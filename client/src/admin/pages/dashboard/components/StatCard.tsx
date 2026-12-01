import type { IconType } from "react-icons";
import { Link } from "react-router-dom";

interface StatCardProps {
  title: string;
  value: string | number;
  icon: IconType;
  color?: string;
  change?: string;
  positive?: boolean;
  description?: string;
  href?: string;
}

function StatCard({
  title,
  value,
  icon: Icon,
  color = "text-violet-400",
  change,
  positive = true,
  description,
  href,
}: StatCardProps) {
  const content = (
    <div
      className="
        rounded-2xl

        border
        border-white/10

        bg-slate-900

        p-6

        transition

        hover:border-violet-500/40
      "
    >
      <div className="flex items-center justify-between">
        <div>
          <p
            className="
              text-sm
              text-gray-400
            "
          >
            {title}
          </p>

          <h2
            className={`
              mt-3

              text-3xl

              font-bold

              ${color}
            `}
          >
            {value}
          </h2>

          {description && (
            <p className="mt-2 text-xs leading-5 text-gray-400">
              {description}
            </p>
          )}

          {change && (
            <p
              className={`
                mt-3

                text-sm

                ${
                  positive
                    ? "text-green-400"
                    : "text-red-400"
                }
              `}
            >
              {change}
            </p>
          )}
        </div>

        <div
          className="
            h-14
            w-14

            rounded-xl

            bg-slate-800

            flex
            items-center
            justify-center
          "
        >
          <Icon
            size={26}
            className={color}
          />
        </div>
      </div>
    </div>
  );

  return href ? (
    <Link to={href} className="block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
      {content}
    </Link>
  ) : (
    content
  );
}

export default StatCard;