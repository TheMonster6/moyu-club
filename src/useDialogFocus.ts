import { useEffect, type RefObject } from 'react'
export function useDialogFocus(
  ref: RefObject<HTMLElement | null>,
  active = true,
) {
  useEffect(() => {
    const node = ref.current
    if (!active || !node) return
    const previous = document.activeElement as HTMLElement
    const visible = () =>
      Array.from(
        node.querySelectorAll<HTMLElement>(
          'button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex="0"]',
        ),
      ).filter((el) => el.getClientRects().length > 0)
    ;(node.querySelector<HTMLElement>('[data-focus]') || visible()[0])?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const focus = visible(),
        first = focus[0],
        last = focus.at(-1)
      if (!first) return
      if (
        !node.contains(document.activeElement) ||
        (event.shiftKey && document.activeElement === first) ||
        (!event.shiftKey && document.activeElement === last)
      ) {
        event.preventDefault()
        ;(event.shiftKey ? last : first)?.focus()
      }
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', key)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', key)
      if (previous?.isConnected) previous.focus()
    }
  }, [ref, active])
}
