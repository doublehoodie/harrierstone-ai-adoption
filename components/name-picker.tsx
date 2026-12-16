"use client"

import { useId, useState } from "react"

/** A text field with a list of known names under it. Shows every name on focus and narrows as you type; any other name is allowed. */
export function NamePicker({
  name,
  value,
  options,
  disabled,
  required,
  onChange,
}: {
  name: string
  value: string
  options: string[]
  disabled?: boolean
  required?: boolean
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const listId = useId()
  const query = value.trim().toLowerCase()
  const exact = options.some((option) => option.toLowerCase() === query)
  const shown = query && !exact ? options.filter((option) => option.toLowerCase().includes(query)) : options
  const visible = open && shown.length > 0

  function choose(option: string) {
    onChange(option)
    setOpen(false)
    setActive(-1)
  }

  return (
    <div className="name-picker">
      <input
        className="input"
        name={name}
        value={value}
        required={required}
        disabled={disabled}
        autoComplete="off"
        role="combobox"
        aria-expanded={visible}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={visible && active >= 0 ? `${listId}-${active}` : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          onChange(event.target.value)
          setOpen(true)
          setActive(-1)
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault()
            setOpen(true)
            setActive((index) => Math.min(index + 1, shown.length - 1))
          } else if (event.key === "ArrowUp") {
            event.preventDefault()
            setActive((index) => Math.max(index - 1, 0))
          } else if (event.key === "Enter" && visible && active >= 0) {
            event.preventDefault()
            choose(shown[active])
          } else if (event.key === "Escape") {
            setOpen(false)
          }
        }}
      />
      {visible && (
        <ul className="name-picker-list" id={listId} role="listbox">
          {shown.map((option, index) => (
            <li
              key={option}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? "active" : undefined}
              onMouseDown={(event) => {
                event.preventDefault()
                choose(option)
              }}
            >
              {option}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
