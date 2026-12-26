import { describe, expect, it } from "vitest";
import {
  getActiveFormatState,
  insertHorizontalRule,
  insertImageMarkdown,
  insertTable,
  setParagraph,
  setTableColumnAlignment,
  toggleBlockquote,
  toggleBold,
  toggleBulletList,
  toggleCodeBlock,
  toggleHeading,
  toggleInlineCode,
  toggleItalic,
  toggleLink,
  toggleOrderedList,
  toggleStrikethrough,
  toggleTaskList,
} from "../editor/commands";
import { runCommand, stateWithCursor } from "./editorHelpers";

const apply = (
  content: string,
  selection: number | { anchor: number; head: number },
  command: Parameters<typeof runCommand>[1],
) => {
  const state = stateWithCursor(content, selection);
  const result = runCommand(state, command);
  return {
    applied: result.applied,
    text: result.state.doc.toString(),
    selection: [result.state.selection.main.from, result.state.selection.main.to],
  };
};

describe("comandos de marcas en línea", () => {
  it("envuelve la selección con negrita", () => {
    expect(apply("hola mundo", { anchor: 5, head: 10 }, toggleBold)).toEqual({
      applied: true,
      text: "hola **mundo**",
      selection: [7, 12],
    });
  });

  it("quita la negrita que rodea la selección", () => {
    expect(apply("hola **mundo**", { anchor: 7, head: 12 }, toggleBold)).toEqual({
      applied: true,
      text: "hola mundo",
      selection: [5, 10],
    });
  });

  it("quita la negrita cuando la selección incluye los marcadores", () => {
    expect(apply("hola **mundo**", { anchor: 5, head: 14 }, toggleBold)).toEqual({
      applied: true,
      text: "hola mundo",
      selection: [5, 10],
    });
  });

  it("inserta marcadores vacíos con el cursor en medio", () => {
    expect(apply("hola", 4, toggleBold)).toEqual({
      applied: true,
      text: "hola****",
      selection: [6, 6],
    });
  });

  it.each([
    ["cursiva", toggleItalic, "*"],
    ["tachado", toggleStrikethrough, "~~"],
    ["código inline", toggleInlineCode, "`"],
  ] as const)("alterna %s", (_name, command, marker) => {
    const wrapped = apply("texto", { anchor: 0, head: 5 }, command);
    expect(wrapped.text).toBe(`${marker}texto${marker}`);
    expect(wrapped.selection).toEqual([marker.length, 5 + marker.length]);

    const [anchor, head] = wrapped.selection;
    const unwrapped = apply(wrapped.text, { anchor: anchor ?? 0, head: head ?? 0 }, command);
    expect(unwrapped.text).toBe("texto");
    expect(unwrapped.selection).toEqual([0, 5]);
  });

  it("no hace nada si no hay forma de despachar", () => {
    const state = stateWithCursor("hola", { anchor: 0, head: 4 });
    expect(toggleBold({ state })).toBe(false);
    expect(toggleLink({ state })).toBe(false);
    expect(toggleHeading({ state }, 1)).toBe(false);
  });
});

describe("comando de enlace", () => {
  it("convierte la selección en enlace y selecciona la URL", () => {
    expect(apply("ver texto", { anchor: 4, head: 9 }, toggleLink)).toEqual({
      applied: true,
      text: "ver [texto](url)",
      selection: [12, 15],
    });
  });

  it("inserta un enlace vacío con el cursor en la URL", () => {
    expect(apply("ver ", 4, toggleLink)).toEqual({
      applied: true,
      text: "ver [](url)",
      selection: [7, 10],
    });
  });

  it("devuelve a texto plano un enlace seleccionado por completo", () => {
    expect(apply("ver [texto](url)", { anchor: 4, head: 16 }, toggleLink)).toEqual({
      applied: true,
      text: "ver texto",
      selection: [4, 9],
    });
  });
});

describe("comando de encabezado", () => {
  it("añade y quita el encabezado del nivel indicado colocando el cursor a la derecha de los #", () => {
    const onEmpty = apply("", 0, (target) => toggleHeading(target, 2));
    expect(onEmpty).toEqual({ applied: true, text: "## ", selection: [3, 3] });

    const added = apply("titulo", 0, (target) => toggleHeading(target, 1));
    expect(added).toEqual({ applied: true, text: "# titulo", selection: [2, 2] });

    const upgraded = apply(added.text, 0, (target) => toggleHeading(target, 4));
    expect(upgraded).toEqual({ applied: true, text: "#### titulo", selection: [5, 5] });

    const removed = apply(added.text, 2, (target) => toggleHeading(target, 1));
    expect(removed).toEqual({ applied: true, text: "titulo", selection: [0, 0] });
  });

  it("cambia de nivel si la línea ya es un encabezado", () => {
    expect(apply("## titulo", 0, (target) => toggleHeading(target, 1)).text).toBe("# titulo");
    expect(apply("# titulo", 0, (target) => toggleHeading(target, 3)).text).toBe("### titulo");
  });

  it("aplica el encabezado a todas las líneas seleccionadas", () => {
    const result = apply("uno\ndos", { anchor: 0, head: 7 }, (target) => toggleHeading(target, 2));
    expect(result.text).toBe("## uno\n## dos");
  });

  it("no incluye la línea siguiente si la selección termina en su inicio", () => {
    const result = apply("uno\ndos", { anchor: 0, head: 4 }, (target) => toggleHeading(target, 1));
    expect(result.text).toBe("# uno\ndos");
  });

  it("rechaza niveles fuera de rango", () => {
    const state = stateWithCursor("titulo", 0);
    expect(toggleHeading({ state, dispatch: () => undefined }, 0)).toBe(false);
    expect(toggleHeading({ state, dispatch: () => undefined }, 7)).toBe(false);
  });

  it("vuelve a párrafo quitando el prefijo de encabezado", () => {
    expect(apply("### Subtítulo", 4, setParagraph).text).toBe("Subtítulo");
    expect(apply("Texto normal", 0, setParagraph).applied).toBe(false);
  });
});

describe("comandos de bloques e inserción WYSIWYG", () => {
  it("alterna lista con viñetas, numerada y de tareas cambiando limpiamente entre tipos", () => {
    const bullet = apply("uno\ndos", { anchor: 0, head: 7 }, toggleBulletList);
    expect(bullet.text).toBe("- uno\n- dos");

    const ordered = apply(bullet.text, { anchor: 0, head: bullet.text.length }, toggleOrderedList);
    expect(ordered.text).toBe("1. uno\n2. dos");

    const tasks = apply(ordered.text, { anchor: 0, head: ordered.text.length }, toggleTaskList);
    expect(tasks.text).toBe("- [ ] uno\n- [ ] dos");

    const plain = apply(tasks.text, { anchor: 0, head: tasks.text.length }, toggleTaskList);
    expect(plain.text).toBe("uno\ndos");
  });

  it("alterna citas en bloque", () => {
    const quoted = apply("línea 1\nlínea 2", { anchor: 0, head: 15 }, toggleBlockquote);
    expect(quoted.text).toBe("> línea 1\n> línea 2");

    const unquoted = apply(quoted.text, { anchor: 0, head: quoted.text.length }, toggleBlockquote);
    expect(unquoted.text).toBe("línea 1\nlínea 2");
  });

  it("inserta, envuelve y desenvuelve bloques de código", () => {
    const emptyBlock = apply("", 0, toggleCodeBlock);
    expect(emptyBlock.text).toBe("```\n\n```");
    expect(emptyBlock.selection).toEqual([4, 4]);

    const wrapped = apply("const x = 1;", { anchor: 0, head: 12 }, toggleCodeBlock);
    expect(wrapped.text).toBe("```\nconst x = 1;\n```");

    const unwrapped = apply(wrapped.text, 6, toggleCodeBlock);
    expect(unwrapped.text).toBe("const x = 1;");
  });

  it("inserta separador horizontal sin provocar encabezado Setext", () => {
    const afterText = apply("Párrafo", 7, insertHorizontalRule);
    expect(afterText.text).toBe("Párrafo\n\n---\n\n");

    const onEmpty = apply("", 0, insertHorizontalRule);
    expect(onEmpty.text).toBe("---\n\n");
  });

  it("inserta tabla GFM de las dimensiones indicadas y selecciona la primera cabecera", () => {
    const result = apply("", 0, (target) => insertTable(target, 3, 2));
    expect(result.text).toBe(
      "| Columna 1 | Columna 2 |\n| --- | --- |\n|   |   |\n|   |   |\n",
    );
    const [from, to] = result.selection;
    expect(result.text.slice(from, to)).toBe("Columna 1");
  });

  it("inserta sintaxis de imagen usando la selección como alt y <...> si hay espacios", () => {
    expect(
      apply("logo", { anchor: 0, head: 4 }, (target) =>
        insertImageMarkdown(target, "assets/imagen-1.png"),
      ).text,
    ).toBe("![logo](assets/imagen-1.png)");

    expect(
      apply("", 0, (target) => insertImageMarkdown(target, "assets/mi foto.png", "Foto")).text,
    ).toBe("![Foto](<assets/mi foto.png>)");
  });

  it("detecta el estado de formato activo en la posición del cursor", () => {
    const headingState = stateWithCursor("## **Negrita** y `code`", 7);
    const active = getActiveFormatState(headingState);
    expect(active.headingLevel).toBe(2);
    expect(active.bold).toBe(true);
    expect(active.italic).toBe(false);

    const taskState = stateWithCursor("- [x] Hacer algo", 8);
    expect(getActiveFormatState(taskState).taskList).toBe(true);
    expect(getActiveFormatState(taskState).bulletList).toBe(false);

    const quoteState = stateWithCursor("> Cita", 3);
    expect(getActiveFormatState(quoteState).blockquote).toBe(true);
    expect(getActiveFormatState(quoteState).inTable).toBe(false);
    expect(getActiveFormatState(quoteState).tableAlignment).toBeNull();
  });

  it("alinea columnas de tablas GFM a izquierda, centro y derecha y alterna al repetir", () => {
    const tableDoc = [
      "| Nombre | Edad | Nota |",
      "| --- | --- | --- |",
      "| Ana | 30 | 9.5 |",
    ].join("\n");

    // Fuera de una tabla no hace nada.
    expect(apply("Texto normal", 4, (target) => setTableColumnAlignment(target, "center")).applied).toBe(false);

    // Cursor en "30" (columna 1, fila de cuerpo).
    const posEdad = tableDoc.indexOf("30");
    expect(getActiveFormatState(stateWithCursor(tableDoc, posEdad))).toMatchObject({
      inTable: true,
      tableAlignment: "none",
    });

    const centered = apply(tableDoc, posEdad, (target) => setTableColumnAlignment(target, "center"));
    expect(centered.applied).toBe(true);
    expect(centered.text.split("\n")[1]).toBe("| --- | :---: | --- |");

    // Cursor en "9.5" (columna 2) -> derecha.
    const posNota = centered.text.indexOf("9.5");
    const right = apply(centered.text, posNota, (target) => setTableColumnAlignment(target, "right"));
    expect(right.text.split("\n")[1]).toBe("| --- | :---: | ---: |");

    // Cursor en "Nombre" (columna 0) -> izquierda.
    const posNombre = right.text.indexOf("Nombre");
    const left = apply(right.text, posNombre, (target) => setTableColumnAlignment(target, "left"));
    expect(left.text.split("\n")[1]).toBe("| :--- | :---: | ---: |");

    // Repetir "center" en columna 1 vuelve a `---`.
    const posEdadAgain = left.text.indexOf("30");
    expect(getActiveFormatState(stateWithCursor(left.text, posEdadAgain))).toMatchObject({
      inTable: true,
      tableAlignment: "center",
    });
    const cleared = apply(left.text, posEdadAgain, (target) => setTableColumnAlignment(target, "center"));
    expect(cleared.text.split("\n")[1]).toBe("| :--- | --- | ---: |");
  });

  it("identifica la columna correcta aunque una celda contenga pipes escapados (\\|)", () => {
    const doc = [
      "| Expr | Resultado |",
      "| --- | --- |",
      "| a \\| b | ok |",
    ].join("\n");

    const posOk = doc.indexOf("ok");
    const aligned = apply(doc, posOk, (target) => setTableColumnAlignment(target, "right"));
    expect(aligned.text.split("\n")[1]).toBe("| --- | ---: |");
  });
});
