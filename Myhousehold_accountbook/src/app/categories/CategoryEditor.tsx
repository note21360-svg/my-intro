"use client";

// 분류 화면: 보기 모드와 편집 모드.
// - 보기: 대분류를 누르면 그 자리에서 소분류가 펼쳐진다.
// - 편집: 손잡이(⠿)를 끌어 순서 변경(같은 단계 안에서만), 이름을 눌러 바로 고치기,
//   스위치로 숨기기, 숨긴 분류는 아래에 모아 둔다.

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { addCategory, reorderCategories, renameCategory, setCategoryHidden, type EditResult } from "./actions";
import { CATEGORY_NAME_MAX } from "@/lib/nickname";

export type EditItem = { id: string; name: string; hidden: boolean; temporary: boolean; usage: number };
export type EditGroup = EditItem & { children: EditItem[] };

type Run = (job: () => Promise<EditResult>, onFail?: () => void) => void;

// ── 작은 조각들 ─────────────────────────────────────

function Badges({ item }: { item: EditItem }) {
  return (
    <>
      {item.temporary && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">임시</span>}
      {item.hidden && <span className="shrink-0 rounded-full bg-gray-200 px-2 py-0.5 text-xs text-gray-600">숨김</span>}
    </>
  );
}

/** 보이기 스위치. 켜짐 = 새 거래에서 고를 수 있음. */
function ShowSwitch({ item, run }: { item: EditItem; run: Run }) {
  const on = !item.hidden;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`${item.name} ${on ? "숨기기" : "보이기"}`}
      onClick={() => run(() => setCategoryHidden(item.id, on))}
      className="flex h-11 w-14 shrink-0 items-center justify-center"
    >
      <span className={`relative h-7 w-12 rounded-full transition-colors ${on ? "bg-gray-900" : "bg-gray-300"}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`} />
      </span>
    </button>
  );
}

/** 이름: 편집 모드에서 누르면 그 자리에서 입력 칸이 된다. */
function EditableName({
  item,
  editing,
  setEditing,
  run,
  bold,
}: {
  item: EditItem;
  editing: boolean;
  setEditing: (id: string | null) => void;
  run: Run;
  bold?: boolean;
}) {
  const [value, setValue] = useState(item.name);

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setValue(item.name);
          setEditing(item.id);
        }}
        className={`min-h-11 min-w-0 flex-1 truncate text-left ${bold ? "text-base font-bold" : "text-base"} ${item.hidden ? "text-gray-400" : ""}`}
      >
        {item.name}
        <span className="ml-1 text-xs font-normal text-gray-400">✎</span>
      </button>
    );
  }

  const save = () => {
    const next = value.trim();
    if (!next || next === item.name) {
      setEditing(null);
      return;
    }
    if (
      item.usage > 0 &&
      !window.confirm(`이 분류를 쓴 거래 ${item.usage}건도 '${next}'(으)로 보여요.\n이름을 바꿀까요?`)
    ) {
      return;
    }
    setEditing(null);
    run(() => renameCategory(item.id, next));
  };

  return (
    <form
      className="flex min-w-0 flex-1 gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <input
        autoFocus
        value={value}
        maxLength={CATEGORY_NAME_MAX}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
        aria-label={`${item.name} 새 이름`}
        className="h-11 min-w-0 flex-1 rounded-xl border border-gray-400 px-3 text-base"
      />
      <button type="submit" className="h-11 shrink-0 rounded-xl bg-gray-900 px-3 text-sm font-medium text-white">
        완료
      </button>
      <button type="button" onClick={() => setEditing(null)} className="h-11 shrink-0 rounded-xl px-2 text-sm text-gray-500">
        취소
      </button>
    </form>
  );
}

function AddForm({ placeholder, onAdd }: { placeholder: string; onAdd: (name: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim()) return;
        onAdd(value);
        setValue("");
      }}
    >
      <input
        value={value}
        maxLength={CATEGORY_NAME_MAX}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        className="h-11 min-w-0 flex-1 rounded-xl border border-dashed border-gray-400 px-3 text-base"
      />
      <button type="submit" className="h-11 shrink-0 rounded-xl bg-gray-100 px-4 text-sm font-medium active:bg-gray-200">
        추가
      </button>
    </form>
  );
}

/** 드래그 가능한 줄. 손잡이로만 끈다(스크롤과 안 부딪히게). */
function SortableRow({
  id,
  label,
  className,
  children,
}: {
  id: string;
  label: string;
  className: string;
  children: (handle: ReactNode) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`${label} 순서 옮기기`}
      className="flex h-11 w-9 shrink-0 cursor-grab touch-none items-center justify-center text-xl text-gray-400 active:cursor-grabbing"
    >
      ⠿
    </button>
  );
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${className} ${isDragging ? "relative z-10 shadow-lg ring-2 ring-gray-900" : ""}`}
    >
      {children(handle)}
    </li>
  );
}

/** 같은 단계 목록을 끌어서 순서 바꾸기. 다른 목록으로는 못 옮긴다. */
function SortableList({
  items,
  onReorder,
  children,
}: {
  items: EditItem[];
  onReorder: (ids: string[]) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = items.map((i) => i.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(ids, from, to));
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
      accessibility={{
        screenReaderInstructions: { draggable: "스페이스로 잡고, 화살표로 옮기고, 스페이스로 놓아요." },
      }}
    >
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

// ── 대분류 카드 ─────────────────────────────────────

function GroupCard({
  group,
  mode,
  open,
  toggle,
  editingId,
  setEditing,
  run,
  reorder,
  handle,
}: {
  group: EditGroup;
  mode: "view" | "edit";
  open: boolean;
  toggle: () => void;
  editingId: string | null;
  setEditing: (id: string | null) => void;
  run: Run;
  reorder: (scope: string, ids: string[]) => void;
  handle?: ReactNode;
}) {
  const visible = group.children.filter((c) => !c.hidden);
  const hidden = group.children.filter((c) => c.hidden);
  const chevron = (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={open}
      aria-label={`${group.name} ${open ? "접기" : "펼치기"}`}
      className="flex h-11 w-9 shrink-0 items-center justify-center text-gray-500"
    >
      <span className={`transition-transform ${open ? "rotate-180" : ""}`}>⌄</span>
    </button>
  );

  return (
    <>
      <div className="flex items-center gap-1">
        {mode === "edit" && handle}
        {mode === "edit" ? (
          <EditableName item={group} editing={editingId === group.id} setEditing={setEditing} run={run} bold />
        ) : (
          <button type="button" onClick={toggle} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left">
            <span className={`truncate text-base font-bold ${group.hidden ? "text-gray-400" : ""}`}>{group.name}</span>
            <span className="shrink-0 text-xs text-gray-400">{visible.length}</span>
          </button>
        )}
        <Badges item={group} />
        {mode === "edit" && editingId !== group.id && <ShowSwitch item={group} run={run} />}
        {editingId !== group.id && chevron}
      </div>

      {open && mode === "view" && (
        <ul className="mt-2 flex flex-wrap gap-2 pb-1">
          {group.children.map((c) => (
            <li
              key={c.id}
              className={`rounded-full px-3 py-1.5 text-sm ${c.hidden ? "bg-gray-50 text-gray-400 line-through" : "bg-gray-100"}`}
            >
              {c.name}
            </li>
          ))}
        </ul>
      )}

      {open && mode === "edit" && (
        <div className="mt-2 space-y-2 border-t border-gray-100 pt-2">
          <SortableList items={visible} onReorder={(ids) => reorder(group.id, ids)}>
            <ul className="space-y-1">
              {visible.map((c) => (
                <SortableRow key={c.id} id={c.id} label={c.name} className="flex items-center gap-1 rounded-xl bg-gray-50 pr-1">
                  {(h) => (
                    <>
                      {h}
                      <EditableName item={c} editing={editingId === c.id} setEditing={setEditing} run={run} />
                      {editingId !== c.id && <ShowSwitch item={c} run={run} />}
                    </>
                  )}
                </SortableRow>
              ))}
            </ul>
          </SortableList>
          {hidden.length > 0 && (
            <div className="space-y-1">
              <p className="px-1 text-xs text-gray-500">숨긴 소분류 {hidden.length}개</p>
              <ul className="space-y-1">
                {hidden.map((c) => (
                  <li key={c.id} className="flex items-center gap-1 rounded-xl border border-dashed border-gray-300 pl-3 pr-1">
                    <EditableName item={c} editing={editingId === c.id} setEditing={setEditing} run={run} />
                    {editingId !== c.id && <ShowSwitch item={c} run={run} />}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <AddForm placeholder={`+ ${group.name}에 소분류 추가`} onAdd={(name) => run(() => addCategory(group.id, name))} />
        </div>
      )}
    </>
  );
}

// ── 화면 전체 ───────────────────────────────────────

export function CategoryEditor({ groups: serverGroups, income }: { groups: EditGroup[]; income: EditGroup[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [editingId, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  // 서버에서 새 값이 오면 화면 값도 바꾼다(드래그 직후에는 화면 값을 먼저 바꿔 둔다).
  const [groups, setGroups] = useState(serverGroups);
  const [prevServer, setPrevServer] = useState(serverGroups);
  if (serverGroups !== prevServer) {
    setPrevServer(serverGroups);
    setGroups(serverGroups);
  }

  const run: Run = (job, onFail) => {
    setMessage(null);
    startTransition(async () => {
      const r = await job();
      if (r.error) {
        onFail?.();
        setMessage({ text: r.error, ok: false });
      } else {
        setMessage({ text: "저장했어요.", ok: true });
      }
      router.refresh();
    });
  };

  const reorder = (scope: string, ids: string[]) => {
    const before = groups;
    const pos = (id: string) => ids.indexOf(id);
    const sortBy = <T extends EditItem>(list: T[]) =>
      [...list].sort((a, b) => (pos(a.id) < 0 ? 1e9 : pos(a.id)) - (pos(b.id) < 0 ? 1e9 : pos(b.id)));
    setGroups(
      scope === "top"
        ? sortBy(groups)
        : groups.map((g) => (g.id === scope ? { ...g, children: sortBy(g.children) } : g)),
    );
    run(() => reorderCategories(ids), () => setGroups(before));
  };

  const toggle = (id: string) =>
    setOpenIds((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const visible = groups.filter((g) => !g.hidden);
  const hidden = groups.filter((g) => g.hidden);
  const card = "rounded-2xl border border-gray-200 bg-white px-2 py-1";
  const common = { mode, editingId, setEditing, run, reorder };

  return (
    <div className="space-y-6">
      <div className="sticky top-0 z-20 -mx-4 flex items-center gap-2 bg-white/95 px-4 py-2">
        <p className="min-w-0 flex-1 text-sm text-gray-500">
          {mode === "view" ? "대분류를 누르면 소분류가 펼쳐져요." : "손잡이를 끌어 순서를, 이름을 눌러 이름을 바꿔요."}
        </p>
        {pending && <span className="text-xs text-gray-400">저장 중…</span>}
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setMessage(null);
            setMode(mode === "view" ? "edit" : "view");
          }}
          className={`h-11 shrink-0 rounded-xl px-4 text-sm font-bold ${mode === "edit" ? "bg-gray-900 text-white" : "bg-gray-100"}`}
        >
          {mode === "edit" ? "완료" : "편집"}
        </button>
      </div>

      {message && (
        <p role="status" className={`rounded-2xl p-3 text-sm ${message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>
          {message.text}
        </p>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-gray-500">지출 분류 · 대분류 {visible.length}개</h2>
        {mode === "edit" ? (
          <SortableList items={visible} onReorder={(ids) => reorder("top", ids)}>
            <ul className="space-y-2">
              {visible.map((g) => (
                <SortableRow key={g.id} id={g.id} label={g.name} className={card}>
                  {(h) => <GroupCard group={g} open={openIds.has(g.id)} toggle={() => toggle(g.id)} handle={h} {...common} />}
                </SortableRow>
              ))}
            </ul>
          </SortableList>
        ) : (
          <ul className="space-y-2">
            {visible.map((g) => (
              <li key={g.id} className={card}>
                <GroupCard group={g} open={openIds.has(g.id)} toggle={() => toggle(g.id)} {...common} />
              </li>
            ))}
          </ul>
        )}
        {mode === "edit" && (
          <div className="rounded-2xl border border-gray-200 p-2">
            <AddForm placeholder="+ 새 대분류" onAdd={(name) => run(() => addCategory(null, name))} />
          </div>
        )}
      </section>

      {hidden.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-gray-500">숨긴 대분류 {hidden.length}개</h2>
          <ul className="space-y-2">
            {hidden.map((g) => (
              <li key={g.id} className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 px-2 py-1">
                <GroupCard group={g} open={openIds.has(g.id)} toggle={() => toggle(g.id)} {...common} />
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500">숨긴 분류는 새 거래에서 고를 수 없지만, 이미 기록된 거래에는 그대로 남아요.</p>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-gray-500">수입 분류</h2>
        <ul className="space-y-2">
          {income.map((g) => (
            <li key={g.id} className="rounded-2xl border border-gray-200 p-3">
              <p className="text-base font-bold">{g.name}</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {g.children.map((c) => (
                  <li key={c.id} className="rounded-full bg-gray-100 px-3 py-1.5 text-sm">
                    {c.name}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <p className="text-xs text-gray-500">수입은 급여만 써요. 급여가 아닌 입금은 수입으로 잡지 않아요.</p>
      </section>
    </div>
  );
}
