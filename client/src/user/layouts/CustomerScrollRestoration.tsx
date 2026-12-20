import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

function CustomerScrollRestoration() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const activeKey = useRef(location.key);
  const previousLocation = useRef<{
    key: string;
    pathname: string;
    search: string;
    hash: string;
  } | null>(null);

  useLayoutEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";

    return () => {
      window.history.scrollRestoration = previousRestoration;
    };
  }, []);

  useEffect(() => {
    const savePosition = () => {
      positions.current.set(activeKey.current, window.scrollY);
    };

    window.addEventListener("scroll", savePosition, { passive: true });
    savePosition();

    return () => {
      window.removeEventListener("scroll", savePosition);
    };
  }, []);

  useLayoutEffect(() => {
    const previous = previousLocation.current;
    const pathnameChanged = previous?.pathname !== location.pathname;
    const hashChanged = previous?.hash !== location.hash;
    const sameLocation =
      previous?.pathname === location.pathname &&
      previous.search === location.search &&
      previous.hash === location.hash;
    const repeatedPush = sameLocation && navigationType !== "POP";

    if (previous && navigationType !== "POP") {
      positions.current.set(previous.key, window.scrollY);
    }

    activeKey.current = location.key;

    if (
      location.hash &&
      (!previous || pathnameChanged || hashChanged || repeatedPush)
    ) {
      const target = document.getElementById(location.hash.slice(1));
      if (target) {
        target.scrollIntoView({ block: "start", behavior: "auto" });
      } else {
        window.scrollTo({ top: 0, behavior: "auto" });
      }
    } else if (navigationType === "POP") {
      const savedPosition = positions.current.get(location.key);
      if (savedPosition !== undefined) {
        window.scrollTo({ top: savedPosition, behavior: "auto" });
      } else if (pathnameChanged) {
        window.scrollTo({ top: 0, behavior: "auto" });
      }
    } else if (pathnameChanged || hashChanged || repeatedPush) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }

    positions.current.set(location.key, window.scrollY);
    previousLocation.current = {
      key: location.key,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
    };
  }, [location, navigationType]);

  return null;
}

export default CustomerScrollRestoration;
