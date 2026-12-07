import { duplicateSurnames } from '../domain/files'
import type { Manager, Settings } from '../domain/types'
import { managerFullName } from '../domain/types'
import { askConfirm } from './Confirm'
import { Help } from './Help'
import { Icon } from './Icon'
import { InSlot } from './slots'

export function ManagersPage(props: { settings: Settings; onChange: (s: Settings) => void }) {
  const { settings, onChange } = props
  const list = settings.managers
  const set = (managers: Manager[]) => onChange({ ...settings, managers })
  const update = (id: string, patch: Partial<Manager>) => set(list.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  const duplicates = duplicateSurnames(list)

  return (
    <div className="page">
      <InSlot to="head">
        <h1>Менеджеры</h1>
        <Help topic="page.managers" />
      </InSlot>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Список менеджеров</h2>
            <p className="muted">Менеджеров: {list.length}. В отчётах блоки идут по алфавиту фамилий.</p>
          </div>
          <button className="primary" onClick={() => set([...list, { id: crypto.randomUUID(), lastName: '', firstName: '', email: '', manualPay1C: false }])}>
            <Icon name="plus" size={16} />
            Добавить менеджера
          </button>
        </div>

        {list.length === 0 ? (
          <p className="notice">Список пуст. Добавьте менеджеров, которые присылают файлы дебиторки.</p>
        ) : (
          <table className="table managers-table">
            <thead>
              <tr>
                <th>
                  Фамилия <Help topic="managers.lastName" />
                </th>
                <th>
                  Имя <Help topic="managers.firstName" />
                </th>
                <th>
                  Email <Help topic="managers.email" />
                </th>
                <th>
                  Ручная проверка «Дата оплаты (1С)» <Help topic="managers.manual" />
                </th>
                <th aria-label="Действия" />
              </tr>
            </thead>
            <tbody>
              {list.map((m) => {
                const dup = duplicates.has(m.id)
                return (
                  <tr key={m.id}>
                    <td>
                      <input value={m.lastName} placeholder="Иванов" aria-invalid={dup || m.lastName.trim() === ''} onChange={(e) => update(m.id, { lastName: e.target.value })} />
                      {dup && <div className="small error-text">Фамилия повторяется: файлы не различить.</div>}
                    </td>
                    <td>
                      <input value={m.firstName} placeholder="Иван" onChange={(e) => update(m.id, { firstName: e.target.value })} />
                    </td>
                    <td>
                      <input type="email" value={m.email} placeholder="ivanov@company.ru" onChange={(e) => update(m.id, { email: e.target.value })} />
                    </td>
                    <td>
                      <label className="check">
                        <input type="checkbox" checked={m.manualPay1C} onChange={(e) => update(m.id, { manualPay1C: e.target.checked })} />
                        {m.manualPay1C ? 'Да' : 'Нет'}
                      </label>
                    </td>
                    <td>
                      <button
                        className="icon-btn danger"
                        aria-label={`Удалить ${m.lastName || 'менеджера'}`}
                        title="Удалить"
                        onClick={async () => {
                          const ok = await askConfirm({
                            title: 'Удалить менеджера?',
                            notes: [{ danger: true, text: `Менеджер «${managerFullName(m) || 'без имени'}» будет удалён из списка. Его файлы на диске не меняются.` }],
                            ok: 'Удалить',
                          })
                          if (ok) set(list.filter((x) => x.id !== m.id))
                        }}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
