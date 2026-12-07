import { useEffect, useRef, useState } from 'react'

/** Пункт окна подтверждения. danger — что-то удалится или перепишется: пункт красный. files — список файлов под текстом. */
export interface ConfirmNote {
  text: string
  danger?: boolean
  files?: string[]
}

export interface ConfirmOptions {
  title: string
  notes: ConfirmNote[]
  /** Надпись кнопки действия. */
  ok: string
}

type Request = ConfirmOptions & { resolve: (ok: boolean) => void }

// Окно одно на приложение: ConfirmHost в App подставляет сюда свой показ.
let show: ((r: Request) => void) | null = null

/** Окно подтверждения в стиле приложения вместо системного confirm(). true — нажата кнопка действия. */
export const askConfirm = (opts: ConfirmOptions) =>
  new Promise<boolean>((resolve) => {
    if (show) show({ ...opts, resolve })
    else resolve(false)
  })

/** Окно подтверждения поверх экрана (<dialog>): Esc и клик мимо окна — отмена, фокус сначала на «Отмена». */
export function ConfirmHost() {
  const [req, setReq] = useState<Request | null>(null)
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    show = setReq
    return () => {
      show = null
    }
  }, [])
  useEffect(() => {
    if (req && !ref.current?.open) ref.current?.showModal()
  }, [req])

  const answer = (ok: boolean) => {
    ref.current?.close()
    req?.resolve(ok)
    setReq(null)
  }
  const danger = req?.notes.some((n) => n.danger) ?? false

  return (
    <dialog
      ref={ref}
      className="confirm-pop"
      aria-labelledby="confirm-title"
      onCancel={(e) => {
        e.preventDefault()
        answer(false)
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) answer(false)
      }}
    >
      {req && (
        <div className="confirm-body">
          <h3 id="confirm-title">{req.title}</h3>
          <ul className="confirm-notes">
            {req.notes.map((n) => (
              <li key={n.text} className={n.danger ? 'is-danger' : ''}>
                {n.text}
                {n.files && (
                  <ul className="confirm-files">
                    {n.files.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <div className="confirm-actions">
            <button onClick={() => answer(false)}>Отмена</button>
            <button className={danger ? 'primary danger' : 'primary'} onClick={() => answer(true)}>
              {req.ok}
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
