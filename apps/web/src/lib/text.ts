/** Puts text at the cursor of a text box and returns the new value and cursor place. */
export function insertAtCursor(
  box: HTMLTextAreaElement | null,
  value: string,
  text: string,
): { value: string; caret: number } {
  const start = box?.selectionStart ?? value.length;
  const end = box?.selectionEnd ?? value.length;
  return { value: value.slice(0, start) + text + value.slice(end), caret: start + text.length };
}
