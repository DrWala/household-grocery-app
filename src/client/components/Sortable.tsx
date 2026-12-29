import { closestCenter, DndContext, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { ReactNode } from 'react'

/** A list that can be reordered by dragging each row's handle. Only the handle starts a drag, so scrolling never moves anything. */
export function SortableList({ ids, onMove, children }: { ids: string[]; onMove: (id: string, overId: string) => void; children: ReactNode }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = ({ active, over }: DragEndEvent) => { if (over && active.id !== over.id) onMove(String(active.id), String(over.id)) }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>{children}</SortableContext>
    </DndContext>
  )
}

/** Takes the place of a handle that is not shown, so rows line up the same with or without one. */
export const HandleSpacer = () => <span className="handle-spacer" aria-hidden />

/** One draggable row. `children` receives the handle button to place wherever the row wants it. */
/** `solo` means there is nothing to swap with, so no handle is shown. */
export function SortableRow({ id, label, className = '', solo = false, children }: { id: string; label: string; className?: string; solo?: boolean; children: (handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  const handle = <button type="button" ref={setActivatorNodeRef} className="handle" aria-label={`Drag to reorder ${label}`} {...attributes} {...listeners}>⠿</button>
  return (
    <div ref={setNodeRef} className={`${className}${isDragging ? ' sortable-dragging' : ''}`} style={{ transform: CSS.Transform.toString(transform), transition }}>
      {children(solo ? <HandleSpacer /> : handle)}
    </div>
  )
}
