// The project switcher. One job per project: a building, a villa, a client.
// It lives in the account strip so the takeoff screen itself is untouched.
import { useEffect, useState } from 'react';
import type { ProjectSummary } from '../data/projects';

interface Props {
  projects: ProjectSummary[];
  current: ProjectSummary | null;
  disabled?: boolean;
  onOpen: (id: string) => void;
  onNew: (name: string) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
}

export function ProjectsBar({ projects, current, disabled, onOpen, onNew, onRename, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [rename, setRename] = useState(current?.name ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setRename(current?.name ?? '');
    setConfirmDelete(false);
  }, [current?.id, current?.name]);

  if (!current) return null;

  return (
    <div className="hz-projects">
      <div className="hz-projects-row">
        <select
          className="hz-projects-select"
          value={current.id}
          disabled={disabled}
          onChange={(event) => onOpen(event.target.value)}
          aria-label="المشروع"
        >
          {projects.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <button type="button" className="hz-projects-link" onClick={() => setOpen((value) => !value)}>
          {open ? 'إغلاق' : 'إدارة المشاريع'}
        </button>
      </div>

      {open && (
        <div className="hz-projects-panel">
          <div className="hz-projects-field">
            <input
              className="hz-projects-input"
              value={newName}
              placeholder="اسم مشروع جديد"
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  onNew(newName);
                  setNewName('');
                }
              }}
            />
            <button
              type="button"
              className="hz-projects-btn"
              onClick={() => {
                onNew(newName);
                setNewName('');
              }}
            >
              إضافة
            </button>
          </div>

          <div className="hz-projects-field">
            <input
              className="hz-projects-input"
              value={rename}
              placeholder="اسم المشروع الحالي"
              onChange={(event) => setRename(event.target.value)}
            />
            <button type="button" className="hz-projects-btn" onClick={() => onRename(rename)}>
              تغيير الاسم
            </button>
          </div>

          <div className="hz-projects-field hz-projects-danger">
            {confirmDelete ? (
              <>
                <span className="hz-projects-note">حذف «{current.name}» بكل بنوده؟</span>
                <button
                  type="button"
                  className="hz-projects-btn is-danger"
                  onClick={() => {
                    setConfirmDelete(false);
                    onDelete();
                  }}
                >
                  أيوه امسح
                </button>
                <button type="button" className="hz-projects-btn" onClick={() => setConfirmDelete(false)}>
                  إلغاء
                </button>
              </>
            ) : (
              <button type="button" className="hz-projects-btn is-quiet" onClick={() => setConfirmDelete(true)}>
                حذف المشروع
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
