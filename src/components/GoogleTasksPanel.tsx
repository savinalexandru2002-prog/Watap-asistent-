import React, { useState, useEffect, useCallback } from 'react';
import {
  isTasksAuthenticated,
  getTasksUserInfo,
  subscribeToTasksAuth,
  signInGoogleTasks,
  signOutGoogleTasks,
  fetchTaskLists,
  createTaskList,
  deleteTaskList,
  fetchTasks,
  createTask,
  toggleTaskStatus,
  deleteTask,
  clearCompletedTasks,
  GoogleTaskList,
  GoogleTaskItem,
  TasksUserInfo,
} from '../lib/googleTasksManager';

export const GoogleTasksPanel: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(isTasksAuthenticated());
  const [userInfo, setUserInfo] = useState<TasksUserInfo | null>(getTasksUserInfo());
  const [loading, setLoading] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [selectedListId, setSelectedListId] = useState<string>('');
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'needsAction' | 'completed'>('all');

  // New task form state
  const [newTitle, setNewTitle] = useState<string>('');
  const [newNotes, setNewNotes] = useState<string>('');
  const [newDue, setNewDue] = useState<string>('');
  const [showAdvancedInputs, setShowAdvancedInputs] = useState<boolean>(false);

  // New task list modal state
  const [showNewListModal, setShowNewListModal] = useState<boolean>(false);
  const [newListName, setNewListName] = useState<string>('');

  // Confirmation modal state for destructive actions (Mandatory for workspace integration)
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    type: 'delete_task' | 'delete_list' | 'clear_completed';
    targetId?: string;
    title?: string;
  } | null>(null);

  // Notifications
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const showNotice = (type: 'success' | 'error' | 'info', text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // Subscribe to auth state changes
  useEffect(() => {
    const unsub = subscribeToTasksAuth((authStatus) => {
      setIsAuthenticated(authStatus);
      setUserInfo(getTasksUserInfo());
    });
    return unsub;
  }, []);

  // Load lists when authenticated
  const loadLists = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const lists = await fetchTaskLists();
      setTaskLists(lists);
      if (lists.length > 0) {
        setSelectedListId((prev) => {
          const stillExists = lists.some((l) => l.id === prev);
          return stillExists ? prev : lists[0].id;
        });
      } else {
        setSelectedListId('');
        setTasks([]);
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Eroare la încărcarea listelor Google Tasks.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      loadLists();
    } else {
      setTaskLists([]);
      setTasks([]);
      setSelectedListId('');
    }
  }, [isAuthenticated, loadLists]);

  // Load tasks when selectedListId changes
  const loadTasks = useCallback(async () => {
    if (!isAuthenticated || !selectedListId) return;
    setActionLoading(true);
    try {
      const items = await fetchTasks(selectedListId);
      setTasks(items);
    } catch (err: any) {
      showNotice('error', err?.message || 'Eroare la încărcarea sarcinilor.');
    } finally {
      setActionLoading(false);
    }
  }, [isAuthenticated, selectedListId]);

  useEffect(() => {
    if (selectedListId) {
      loadTasks();
    }
  }, [selectedListId, loadTasks]);

  // Handle Google Login for Tasks
  const handleConnect = async () => {
    setLoading(true);
    const result = await signInGoogleTasks();
    setLoading(false);
    if (result.success) {
      showNotice('success', `Conectat cu succes ca ${result.user?.email || 'Google Workspace'}`);
    } else {
      showNotice('error', result.error || 'Autentificarea a eșuat.');
    }
  };

  // Handle Google Disconnect
  const handleDisconnect = () => {
    signOutGoogleTasks();
    showNotice('info', 'Deconectat de la Google Tasks. Token-ul din memorie a fost șters.');
  };

  // Handle Create Task
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      showNotice('error', 'Te rugăm să introduci un titlu pentru sarcină.');
      return;
    }
    if (!selectedListId) {
      showNotice('error', 'Selectează sau creează o listă mai întâi.');
      return;
    }

    setActionLoading(true);
    try {
      const created = await createTask(selectedListId, {
        title: newTitle.trim(),
        notes: newNotes.trim() || undefined,
        due: newDue || undefined,
      });
      setTasks((prev) => [created, ...prev]);
      setNewTitle('');
      setNewNotes('');
      setNewDue('');
      setShowAdvancedInputs(false);
      showNotice('success', `Sarcina "${created.title}" a fost adăugată în Google Tasks!`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Eroare la crearea sarcinii.');
    } finally {
      setActionLoading(false);
    }
  };

  // Handle Toggle Status
  const handleToggleStatus = async (task: GoogleTaskItem) => {
    const isNowCompleted = task.status !== 'completed';
    // Optimistic UI update
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? {
              ...t,
              status: isNowCompleted ? 'completed' : 'needsAction',
              completed: isNowCompleted ? new Date().toISOString() : undefined,
            }
          : t
      )
    );

    try {
      await toggleTaskStatus(selectedListId, task.id, isNowCompleted);
      showNotice(
        'success',
        isNowCompleted ? `Sarcina "${task.title}" a fost marcată ca finalizată!` : `Sarcina "${task.title}" este din nou activă.`
      );
    } catch (err: any) {
      // Revert on error
      loadTasks();
      showNotice('error', err?.message || 'Eroare la actualizarea statusului sarcinii.');
    }
  };

  // Handle Create List
  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;

    setActionLoading(true);
    try {
      const created = await createTaskList(newListName.trim());
      setTaskLists((prev) => [...prev, created]);
      setSelectedListId(created.id);
      setNewListName('');
      setShowNewListModal(false);
      showNotice('success', `Lista "${created.title}" a fost creată!`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Eroare la crearea listei.');
    } finally {
      setActionLoading(false);
    }
  };

  // Execute confirmed destructive actions
  const executeConfirmedAction = async () => {
    if (!confirmModal) return;
    const { type, targetId, title } = confirmModal;
    setConfirmModal(null);
    setActionLoading(true);

    try {
      if (type === 'delete_task' && targetId) {
        await deleteTask(selectedListId, targetId);
        setTasks((prev) => prev.filter((t) => t.id !== targetId));
        showNotice('success', `Sarcina "${title || 'selectată'}" a fost ștearsă din Google Tasks.`);
      } else if (type === 'delete_list' && targetId) {
        await deleteTaskList(targetId);
        setTaskLists((prev) => prev.filter((l) => l.id !== targetId));
        showNotice('success', `Lista "${title || 'selectată'}" a fost ștearsă.`);
      } else if (type === 'clear_completed') {
        await clearCompletedTasks(selectedListId);
        setTasks((prev) => prev.filter((t) => t.status !== 'completed'));
        showNotice('success', 'Sarcinile finalizate au fost curățate.');
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Eroare la executarea acțiunii.');
      loadTasks();
    } finally {
      setActionLoading(false);
    }
  };

  // Filter tasks based on statusFilter
  const filteredTasks = tasks.filter((t) => {
    if (statusFilter === 'needsAction') return t.status !== 'completed';
    if (statusFilter === 'completed') return t.status === 'completed';
    return true;
  });

  const activeCount = tasks.filter((t) => t.status !== 'completed').length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const currentList = taskLists.find((l) => l.id === selectedListId);

  return (
    <div className="space-y-6">
      {/* Toast Notice */}
      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-300'
              : notice.type === 'error'
              ? 'bg-red-950/60 border-red-500/30 text-red-300'
              : 'bg-cyan-950/60 border-cyan-500/30 text-cyan-300'
          }`}
        >
          <div className="flex items-center gap-2">
            <span>{notice.type === 'success' ? '✅' : notice.type === 'error' ? '⚠️' : 'ℹ️'}</span>
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-slate-400 hover:text-white cursor-pointer px-1 text-sm"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Header Card */}
      <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-2xl shrink-0">
              📝
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-semibold text-white">Google Tasks Workspace Sync</h2>
                <span
                  className={`text-xs px-2.5 py-0.5 rounded-full border ${
                    isAuthenticated
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  }`}
                >
                  {isAuthenticated ? '🟢 Conectat' : '🟡 Neautentificat'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Sincronizare directă cu listele tale oficiale Google Tasks. Token-urile sunt păstrate strict în memorie conform standardelor Google.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={loadTasks}
                  disabled={actionLoading || loading}
                  className="h-10 px-4 bg-[#141A23] hover:bg-[#1C2533] text-slate-200 border border-white/[0.08] rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <span>🔄</span>
                  <span>{actionLoading ? 'Se actualizează...' : 'Reîmprospătează'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="h-10 px-4 bg-[#141A23] hover:bg-red-950/40 text-red-400 border border-red-500/30 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <span>🚪</span>
                  <span>Deconectează</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleConnect}
                disabled={loading}
                className="h-10 px-5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-sm"
              >
                <span>🔑</span>
                <span>{loading ? 'Se conectează...' : 'Conectează Google Tasks'}</span>
              </button>
            )}
          </div>
        </div>

        {/* User Badge if Authenticated */}
        {isAuthenticated && userInfo && (
          <div className="mt-4 pt-4 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
            <div className="flex items-center gap-2.5">
              {userInfo.photo ? (
                <img
                  src={userInfo.photo}
                  alt={userInfo.name || 'User'}
                  className="w-6 h-6 rounded-full border border-white/20"
                />
              ) : (
                <span className="text-base">👤</span>
              )}
              <span className="font-medium text-white">{userInfo.name}</span>
              <span className="text-slate-500">({userInfo.email})</span>
            </div>
            <div className="flex items-center gap-2 text-slate-400">
              <span>📂 Liste active: <strong className="text-white">{taskLists.length}</strong></span>
              <span>•</span>
              <span>📝 Total sarcini: <strong className="text-white">{tasks.length}</strong></span>
            </div>
          </div>
        )}
      </section>

      {/* When not authenticated */}
      {!isAuthenticated && (
        <section className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-8 text-center space-y-4">
          <div className="text-4xl">📋</div>
          <h3 className="text-base font-semibold text-white">Gestionează-ți sarcinile direct din Alexia</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Apasă pe butonul de mai sus pentru a conecta contul tău Google Workspace. Vei putea vedea, bifa, crea și șterge sarcini sincronizate în timp real cu Google Tasks și pe telefonul tău.
          </p>
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={handleConnect}
              disabled={loading}
              className="h-11 px-6 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-xl text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>🔑</span>
              <span>Conectează-te cu Google</span>
            </button>
          </div>
        </section>
      )}

      {/* Main Content when authenticated */}
      {isAuthenticated && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Left Column: Lists Sidebar */}
          <div className="lg:col-span-1 space-y-4">
            <div className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-white/[0.07]">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <span>📂</span>
                  <span>Listele Tale</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowNewListModal(true)}
                  className="text-xs text-blue-400 hover:text-blue-300 font-medium flex items-center gap-1 cursor-pointer"
                >
                  <span>➕</span>
                  <span>Listă Nouă</span>
                </button>
              </div>

              {loading && taskLists.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">Se încarcă listele...</div>
              ) : taskLists.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">Nu ai nicio listă de sarcini.</div>
              ) : (
                <div className="space-y-1 max-h-[420px] overflow-y-auto pr-1">
                  {taskLists.map((list) => {
                    const isSelected = list.id === selectedListId;
                    return (
                      <div
                        key={list.id}
                        className={`group flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600/20 text-blue-300 border border-blue-500/30 font-semibold'
                            : 'text-slate-300 hover:bg-white/[0.04]'
                        }`}
                        onClick={() => setSelectedListId(list.id)}
                      >
                        <div className="flex items-center gap-2 min-w-0 truncate">
                          <span>{isSelected ? '📌' : '📁'}</span>
                          <span className="truncate">{list.title}</span>
                        </div>
                        {taskLists.length > 1 && (
                          <button
                            type="button"
                            title="Șterge lista"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmModal({
                                isOpen: true,
                                type: 'delete_list',
                                targetId: list.id,
                                title: list.title,
                              });
                            }}
                            className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-red-400 p-1 cursor-pointer transition-opacity"
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Quick Tips Box */}
            <div className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-4 text-xs text-slate-400 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-slate-300">
                <span>💡</span>
                <span>Sincronizare Alexia</span>
              </div>
              <p className="leading-relaxed">
                Sarcinile adăugate aici apar instant pe telefonul tău în aplicația Google Tasks sau Google Calendar.
              </p>
            </div>
          </div>

          {/* Right Column: Tasks Manager */}
          <div className="lg:col-span-3 space-y-4">
            {/* Add Task Box */}
            <form onSubmit={handleCreateTask} className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <span>➕</span>
                  <span>Adaugă Sarcină în «{currentList?.title || 'Lista Selectată'}»</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowAdvancedInputs((v) => !v)}
                  className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  {showAdvancedInputs ? 'Ascunde detalii ▲' : 'Mai multe opțiuni (notă, dată) ▼'}
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Ce trebuie rezolvat? (ex: Verifică raportul de vânzări...)"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="flex-1 h-10 px-3.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={actionLoading || !newTitle.trim()}
                  className="h-10 px-5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-semibold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>Adaugă</span>
                  <span>➕</span>
                </button>
              </div>

              {showAdvancedInputs && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.06] animate-fadeIn">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      📝 Notițe / Detalii (opțional)
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Detalii suplimentare, linkuri, pași..."
                      value={newNotes}
                      onChange={(e) => setNewNotes(e.target.value)}
                      className="w-full p-2.5 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      📅 Dată Limită (Due Date)
                    </label>
                    <input
                      type="date"
                      value={newDue}
                      onChange={(e) => setNewDue(e.target.value)}
                      className="w-full h-10 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              )}
            </form>

            {/* Filter Tabs & Bulk Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B0E14] border border-white/[0.08] rounded-xl p-3">
              <div className="flex items-center gap-1 bg-[#05070B] p-1 rounded-lg border border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    statusFilter === 'all'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Toate ({tasks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('needsAction')}
                  className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    statusFilter === 'needsAction'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Active ({activeCount})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('completed')}
                  className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    statusFilter === 'completed'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Finalizate ({completedCount})
                </button>
              </div>

              {completedCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmModal({
                      isOpen: true,
                      type: 'clear_completed',
                      title: 'sarcinile finalizate',
                    })
                  }
                  className="h-8 px-3 text-xs text-slate-400 hover:text-red-400 font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <span>🧹</span>
                  <span>Curăță finalizate ({completedCount})</span>
                </button>
              )}
            </div>

            {/* Tasks List */}
            <div className="bg-[#0B0E14] border border-white/[0.08] rounded-2xl p-5 space-y-2">
              {actionLoading && tasks.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  <span>⏳ Se încarcă sarcinile din Google Tasks...</span>
                </div>
              ) : filteredTasks.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 space-y-1">
                  <div className="text-2xl">✨</div>
                  <p className="text-slate-400 font-medium">Nicio sarcină în acest filtru.</p>
                  <p className="text-slate-600">Adaugă o sarcină nouă folosind formularul de mai sus.</p>
                </div>
              ) : (
                <div className="divide-y divide-white/[0.05]">
                  {filteredTasks.map((task) => {
                    const isCompleted = task.status === 'completed';
                    const formattedDue = task.due
                      ? new Date(task.due).toLocaleDateString('ro-RO', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })
                      : null;

                    return (
                      <div
                        key={task.id}
                        className="py-3 flex items-start justify-between gap-3 group transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          {/* Checkbox */}
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(task)}
                            className={`w-5 h-5 rounded-md border mt-0.5 flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                              isCompleted
                                ? 'bg-emerald-500 border-emerald-500 text-slate-950 font-bold text-xs'
                                : 'border-slate-600 hover:border-blue-400 bg-[#05070B]'
                            }`}
                          >
                            {isCompleted ? '✓' : ''}
                          </button>

                          {/* Task details */}
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-medium leading-snug break-words ${
                                isCompleted
                                  ? 'line-through text-slate-500'
                                  : 'text-slate-100'
                              }`}
                            >
                              {task.title}
                            </p>
                            {task.notes && (
                              <p className="text-[11px] text-slate-400 mt-1 whitespace-pre-wrap break-words leading-relaxed">
                                {task.notes}
                              </p>
                            )}
                            {formattedDue && (
                              <div className="flex items-center gap-1 text-[10px] text-amber-400 mt-1.5 font-mono">
                                <span>📅</span>
                                <span>Dată limită: {formattedDue}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title="Șterge sarcina (necesită confirmare)"
                            onClick={() =>
                              setConfirmModal({
                                isOpen: true,
                                type: 'delete_task',
                                targetId: task.id,
                                title: task.title,
                              })
                            }
                            className="w-7 h-7 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-950/30 flex items-center justify-center cursor-pointer text-xs"
                          >
                            🗑️
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Creare Listă Nouă */}
      {showNewListModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0B0E14] border border-white/[0.12] rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-2xl animate-scaleUp">
            <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <span>📂</span>
                <span>Creează Listă Nouă Google Tasks</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowNewListModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleCreateList} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nume Listă
                </label>
                <input
                  type="text"
                  autoFocus
                  placeholder="ex: Proiecte Personale, WhatsApp Reminders..."
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  className="w-full h-10 px-3 bg-[#05070B] border border-white/[0.1] rounded-xl text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewListModal(false)}
                  className="h-9 px-4 bg-[#141A23] hover:bg-[#1C2533] text-slate-300 rounded-xl text-xs font-medium cursor-pointer"
                >
                  Anulează
                </button>
                <button
                  type="submit"
                  disabled={!newListName.trim() || actionLoading}
                  className="h-9 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Creează Lista
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Mandatory Workspace Confirmation Dialog for Destructive Actions */}
      {confirmModal && confirmModal.isOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0B0E14] border border-red-500/30 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl animate-scaleUp">
            <div className="flex items-center gap-3 text-red-400">
              <span className="text-2xl">⚠️</span>
              <h3 className="text-sm font-semibold text-white">
                {confirmModal.type === 'delete_task'
                  ? 'Confirmare Ștergere Sarcină'
                  : confirmModal.type === 'delete_list'
                  ? 'Confirmare Ștergere Listă'
                  : 'Confirmare Curățare Sarcini Finalizate'}
              </h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {confirmModal.type === 'delete_task'
                ? `Ești sigur că dorești să ștergi definitiv sarcina "${confirmModal.title}" din Google Tasks? Această acțiune nu poate fi anulată.`
                : confirmModal.type === 'delete_list'
                ? `Ești sigur că dorești să ștergi definitiv lista "${confirmModal.title}" și toate sarcinile din ea din Google Tasks?`
                : 'Ești sigur că dorești să ștergi toate sarcinile marcate ca finalizate din această listă?'}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="h-9 px-4 bg-[#141A23] hover:bg-[#1C2533] text-slate-300 rounded-xl text-xs font-medium cursor-pointer"
              >
                Anulează
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className="h-9 px-4 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-semibold cursor-pointer shadow-sm"
              >
                Confirmă Ștergerea
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
