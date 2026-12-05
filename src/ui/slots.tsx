import { createContext, use, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Места в раме приложения вне прокрутки страницы: шапка (на одной базовой линии с логотипом) и колонка вкладок.
 * Раму рисует App, а содержимое туда выводит сама страница — порталом.
 */
export const Slots = createContext<{ head: HTMLElement | null; tabs: HTMLElement | null }>({ head: null, tabs: null })

export function InSlot(props: { to: 'head' | 'tabs'; children: ReactNode }) {
  const el = use(Slots)[props.to]
  return el ? createPortal(props.children, el) : null
}
