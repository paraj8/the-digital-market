
import { FiMail, FiArrowRight } from "react-icons/fi";
import { supportEmailLink } from "../../../../config/businessInfo";

function MobileNewsletter() {
  return (
    <section className="px-4 py-3">
      <div
        className="
          relative
          overflow-hidden
          rounded-3xl
          border
          border-white/10
          bg-[#121826]
          px-5
          py-5
          text-center
        "
      >
        {/* Background glow */}
        <div
          className="
            pointer-events-none
            absolute
            -left-20
            -top-20
            h-48
            w-48
            rounded-full
            bg-violet-600/15
            blur-3xl
          "
        />

        <div
          className="
            pointer-events-none
            absolute
            -bottom-24
            -right-20
            h-56
            w-56
            rounded-full
            bg-blue-600/10
            blur-3xl
          "
        />

        <div className="relative z-10 flex flex-col items-center">
          {/* Icon */}
          <div
            className="
              mb-2
              flex
              h-9
              w-9
              items-center
              justify-center
              rounded-xl
              border
              border-violet-500/20
              bg-violet-500/10
              text-violet-300
            "
          >
            <FiMail size={17} />
          </div>

          {/* Heading */}
          <h2
            className="
              text-xl
              font-bold
              leading-tight
              text-white
            "
          >
            Stay in the Loop
          </h2>

          {/* Description */}
          <p
            className="
              mt-1
              max-w-sm
              text-xs
              leading-5
              text-gray-400
            "
          >
            Interested in product news or offers? Contact us to ask about
            marketing updates. Messages are sent only with your consent.
          </p>

          <a
            href={supportEmailLink("Marketing preferences")}
            className="
              mt-3
              inline-flex
              min-h-10
              max-w-full
              items-center
              justify-center
              gap-2
              rounded-xl
              bg-gradient-to-r
              from-violet-600
              to-blue-600
              px-4
              text-xs
              font-semibold
              text-white
              shadow-lg
              shadow-violet-900/20
              focus-visible:outline
              focus-visible:outline-2
              focus-visible:outline-offset-2
              focus-visible:outline-violet-500
            "
          >
            <span className="min-w-0 break-words text-center">
              Email support about marketing preferences
            </span>
            <FiArrowRight aria-hidden="true" size={15} />
          </a>

          <p className="mt-2 text-[10px] text-gray-400">
            You can withdraw marketing consent by contacting support.
          </p>
        </div>
      </div>
    </section>
  );
}

export default MobileNewsletter;
