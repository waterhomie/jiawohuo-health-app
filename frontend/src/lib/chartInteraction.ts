export function activeTooltipKey(selectedKey: string | null, hoveredKey: string | null): string | null {
  return selectedKey ?? hoveredKey;
}
