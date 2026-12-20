import { FiMail, FiArrowRight } from "react-icons/fi";
import { supportEmailLink } from "../../../../config/businessInfo";

function Newsletter() {
  return (
    <section className="px-4 py-6 lg:px-6">
      <div
        className="
          relative
          overflow-hidden
          rounded-3xl
          border
          border-white/10
          bg-[#121826]
          px-6
          py-10
          sm:px-10
          lg:px-14
          lg:py-12
        "
      >
        {/* Background glow */}
        <div
          className="
            pointer-events-none
            absolute
            -left-24
            -top-24
            h-64
            w-64
            rounded-full
            bg-violet-600/15
            blur-3xl
          "
        />

        <div
          className="
            pointer-events-none
            absolute
            -bottom-32
            -right-20
            h-72
            w-72
            rounded-full
            bg-blue-600/10
            blur-3xl
          "
        />

        <div
          className="
            relative
            z-10
            mx-auto
            max-w-3xl
            text-center
          "
        >
          {/* Icon */}
          <div
            className="
              mx-auto
              mb-5
              flex
              h-12
              w-12
              items-center
              justify-center
              rounded-2xl
              border
              border-violet-500/20
              bg-violet-500/10
              text-violet-300
            "
          >
            <FiMail size={21} />
          </div>

          {/* Heading */}
          <h2
            className="
              text-2xl
              font-bold
              leading-tight
              text-white
              sm:text-3xl
              lg:text-4xl
            "
          >
            Stay in the Loop
          </h2>

          <p
            className="
              mx-auto
              mt-3
              max-w-xl
              text-sm
              leading-6
              text-gray-400
              sm:text-base
            "
          >
            Interested in product news or offers? Contact us to ask about
            marketing updates. Messages are sent only with your consent.
          </p>

          <a
            href={supportEmailLink("Marketing preferences")}
            className="
              mt-7
              inline-flex
              min-h-12
              max-w-full
              items-center
              justify-center
              gap-2
              rounded-xl
              bg-gradient-to-r
              from-violet-600
              to-blue-600
              px-6
              text-sm
              font-semibold
              text-white
              shadow-lg
              shadow-violet-900/20
              transition
              hover:opacity-90
              focus-visible:outline
              focus-visible:outline-2
              focus-visible:outline-offset-2
              focus-visible:outline-violet-500
            "
          >
            <span className="min-w-0 break-words">
              Email support about marketing preferences
            </span>
            <FiArrowRight aria-hidden="true" size={16} />
          </a>

          <p className="mt-4 text-xs text-gray-400">
            You can withdraw marketing consent by contacting support.
          </p>
        </div>
      </div>
    </section>
  );
}

export default Newsletter;