import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "../App";
import { t } from "../i18n";

describe("App", () => {
  it("renderiza la shell con el EditorHost y los textos en español", () => {
    render(<App />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t("app.name"));
    expect(screen.getByText(t("shell.phaseBadge"))).toBeTruthy();
    expect(screen.getByText(t("shell.footer"))).toBeTruthy();
    expect(document.title).toBe(t("app.title"));
    expect(screen.getByTestId("editor-host").querySelector(".cm-editor")).not.toBeNull();
  });

  it("alterna entre Live Preview y código fuente", () => {
    render(<App />);

    const button = screen.getByRole("button", { name: t("editor.toggleMode") });
    expect(button.textContent).toContain(t("editor.modeLive"));

    fireEvent.click(button);
    expect(button.textContent).toContain(t("editor.modeSource"));

    fireEvent.click(button);
    expect(button.textContent).toContain(t("editor.modeLive"));
  });
});
