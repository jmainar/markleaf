import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "../App";
import { t } from "../i18n";

describe("App", () => {
  it("renderiza la shell minimalista con los textos en español", () => {
    render(<App />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t("app.name"));
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(t("shell.headline"));
    expect(screen.getByText(t("shell.phaseBadge"))).toBeTruthy();
    expect(screen.getByText(t("shell.footer"))).toBeTruthy();
    expect(document.title).toBe(t("app.title"));
  });
});
