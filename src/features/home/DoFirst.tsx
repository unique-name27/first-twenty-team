// The 'Do first' bar: the few things that cannot wait, with one button each. Home shows overdue legal
// deadlines in it, Hiring what is stopping candidates. The first item is the most urgent one.
import { type ReactNode, useId } from 'react'
import { cx, Icon } from '@/ui'

export function DoFirstBar({ note, children, footer }: { /** The count, beside the heading. */ note: string; /** DoFirstItem rows, three at most. */ children: ReactNode; footer?: ReactNode }) {
  const headId = useId()
  return (
    <section aria-labelledby={headId} className="ft-panel ft-dofirst @container rounded-2xl border border-line bg-surface">
      <div className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 id={headId} className="text-[21px] leading-tight font-bold text-ink">
            Do first
          </h2>
          <p className="ft-dofirst__count inline-flex items-center gap-1.5 text-[14.5px] font-semibold text-bad">
            <Icon name="alert" size={16} />
            {note}
          </p>
        </div>
        <ul className="grid gap-3 @[820px]:auto-cols-fr @[820px]:grid-flow-col">{children}</ul>
        {footer}
      </div>
    </section>
  )
}

export function DoFirstItem({ title, when, first, children }: { title: string; when: string; first?: boolean; /** Its button. */ children: ReactNode }) {
  return (
    <li className={cx('ft-dofirst__item flex items-center justify-between gap-3 rounded-xl border border-line-strong px-4 py-3', first && 'ft-dofirst__item--first')}>
      <span className="min-w-0">
        <span className="block text-[15.5px] leading-snug font-semibold">{title}</span>
        <span className="block text-[13.5px]">{when}</span>
      </span>
      {children}
    </li>
  )
}
