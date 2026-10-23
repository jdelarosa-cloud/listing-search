import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Vitest runs without globals, so Testing Library cannot auto-register its
// cleanup; unmount after every test so renders do not leak between tests.
afterEach(cleanup);

// jsdom does not implement scrolling and logs an error for every call; the
// detail page scrolls to the top when it opens.
window.scrollTo = () => {};
