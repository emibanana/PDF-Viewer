import { useRef, useState, type Ref } from "react";
import {
  ColorInput as MantineColorInput,
  Popover,
  type ColorInputProps as MantineColorInputProps,
} from "@mantine/core";
import { ColorPalette } from "@editor/ui/ColorPalette";

/**
 * Mantine's ColorInput with the app's {@link ColorPalette} as its dropdown.
 * Takes the same props; pass `popoverProps.opened` to control the dropdown.
 */
export function PaletteColorInput({
  popoverProps,
  onFocus,
  onBlur,
  onClick,
  onKeyDown,
  ref,
  ...props
}: MantineColorInputProps & {
  ref?: Ref<HTMLInputElement>;
  "data-testid"?: string;
}) {
  const [opened, setOpened] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const usable = !props.disabled && !props.readOnly;
  return (
    <Popover
      opened={opened && usable}
      onChange={setOpened}
      position="bottom-start"
      offset={5}
      shadow="md"
      // Its roles would replace the input's id, which labels point at.
      withRoles={false}
      transitionProps={{ duration: 0 }}
      {...popoverProps}
    >
      <Popover.Target>
        <MantineColorInput
          {...props}
          ref={ref}
          popoverProps={{ opened: false }}
          onFocus={(event) => {
            setOpened(true);
            onFocus?.(event);
          }}
          onClick={(event) => {
            setOpened(true);
            onClick?.(event);
          }}
          onBlur={(event) => {
            if (!dropdownRef.current?.contains(event.relatedTarget))
              setOpened(false);
            onBlur?.(event);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" || event.key === "Enter")
              setOpened(false);
            if (event.key === "ArrowDown") {
              event.preventDefault();
              dropdownRef.current?.querySelector("button")?.focus();
            }
            onKeyDown?.(event);
          }}
        />
      </Popover.Target>
      <Popover.Dropdown
        ref={dropdownRef}
        p="xs"
        // Focus stays in the input, whose blur closes the dropdown.
        onMouseDown={(event) => event.preventDefault()}
      >
        <ColorPalette
          value={props.value ?? ""}
          onPreview={props.onChange}
          onPick={(color) => props.onChangeEnd?.(color)}
        />
      </Popover.Dropdown>
    </Popover>
  );
}
