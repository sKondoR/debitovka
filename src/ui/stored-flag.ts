import { useState } from 'react'

// Флажки удобства одного окна (свёрнут ли лог, левый столбец); хранилище может быть недоступно.
const readFlag = (key: string) => {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

const writeFlag = (key: string, value: boolean) => {
  try {
    localStorage.setItem(key, value ? '1' : '0')
  } catch {
    // Не запомнили — при следующем запуске снова значение по умолчанию.
  }
}

/** Флажок, который окно помнит между запусками: [значение, переключить]. По умолчанию false. */
export function useStoredFlag(key: string): [boolean, () => void] {
  const [value, setValue] = useState(() => readFlag(key))
  const toggle = () => {
    writeFlag(key, !value)
    setValue(!value)
  }
  return [value, toggle]
}
