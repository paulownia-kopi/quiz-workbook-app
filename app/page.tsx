'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';

type UserRow = {
  id: string;
  name: string;
};

type WorkbookRow = {
  id: string;
  title: string;
  url: string;
  memo: string;
  created_by: string;
  created_at: string;
  is_completed: boolean;
  is_hidden: boolean;
};

type StatusValue = 'unheard' | 'planned' | 'partial' | 'all';

type UserStatusRow = {
  workbook_id: string;
  user_id: string;
  status: StatusValue;
  note: string;
  liked: boolean;
};

type SessionLogRow = {
  id: string;
  workbook_id: string;
  end_point: string;
  participant_ids: string[];
  is_finished_here: boolean;
  created_at: string;
};

type TabKey = 'browse' | 'register' | 'logs' | 'guide' | 'admin';
type FilterKey = 'all' | 'unheard_selected' | 'one_read' | 'has_liked';
type SortKey = 'newest' | 'most_liked' | 'my_status';

const STORAGE_USER_KEY = 'quiz_workbook_selected_user_v1';

const STATUS_LABELS: Record<StatusValue, string> = {
  unheard: '未読',
  planned: '今後聞く予定あり',
  partial: '一部読んだ',
  all: '全部読んだ',
};

const STATUS_ORDER_SCORE: Record<StatusValue, number> = {
  unheard: 0,
  planned: 1,
  partial: 2,
  all: 3,
};

function normalizeUserSortKey(id: string): string {
  const match = id.match(/^([a-zA-Z_-]+)(\d+)$/);
  if (!match) return id;
  return `${match[1]}${match[2].padStart(4, '0')}`;
}

function formatDateOnly(isoString: string): string {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

export default function QuizWorkbookManagerPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [workbooks, setWorkbooks] = useState<WorkbookRow[]>([]);
  const [statuses, setStatuses] = useState<UserStatusRow[]>([]);
  const [logs, setLogs] = useState<SessionLogRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 初回ユーザー選択ゲート
  const [hasSelectedInitialUser, setHasSelectedInitialUser] = useState(false);
  const [entryUserId, setEntryUserId] = useState<string>('');

  const [activeTab, setActiveTab] = useState<TabKey>('browse');
  const [currentUserId, setCurrentUserId] = useState<string>('u01');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterKey>('all');
  const [sortMode, setSortMode] = useState<SortKey>('newest');

  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  // ② 新規問題集登録（登録者は選択中ユーザーに固定）
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newMemo, setNewMemo] = useState('');
  const [submittingWorkbook, setSubmittingWorkbook] = useState(false);

  // ① 登録問題集の編集・削除モーダル
  const [editingWorkbook, setEditingWorkbook] = useState<WorkbookRow | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editMemo, setEditMemo] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingWorkbook, setDeletingWorkbook] = useState(false);

  // ③ 読んだ問題集ログ追記
  const [logWorkbookId, setLogWorkbookId] = useState('');
  const [logEndPoint, setLogEndPoint] = useState('');
  const [logParticipantIds, setLogParticipantIds] = useState<string[]>([]);
  const [logFinishedHere, setLogFinishedHere] = useState(false);
  const [submittingLog, setSubmittingLog] = useState(false);

  const [expandedPastLogs, setExpandedPastLogs] = useState<Record<string, boolean>>({});

  // ④ 管理者パスコード＆管理者画面遷移
  const [passcodeInput, setPasscodeInput] = useState('');
  const [verifiedPasscode, setVerifiedPasscode] = useState('');
  const [verifyingAdmin, setVerifyingAdmin] = useState(false);
  const [deletingLogId, setDeletingLogId] = useState<string | null>(null);

  const notify = (msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setBannerMsg(null);
    } else {
      setBannerMsg(msg);
      setErrorMsg(null);
    }
  };

  useEffect(() => {
    if (!bannerMsg && !errorMsg) return;
    const timer = window.setTimeout(() => {
      setBannerMsg(null);
      setErrorMsg(null);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [bannerMsg, errorMsg]);

  const fetchAllData = async () => {
    setLoading(true);
    try {
      const [uRes, wRes, sRes, lRes] = await Promise.all([
        supabase.from('users').select('id, name'),
        supabase.from('workbooks').select('*').order('created_at', { ascending: false }),
        supabase.from('user_workbook_statuses').select('*'),
        supabase.from('session_logs').select('*').order('created_at', { ascending: false }),
      ]);

      if (uRes.error) throw uRes.error;
      if (wRes.error) throw wRes.error;
      if (sRes.error) throw sRes.error;
      if (lRes.error) throw lRes.error;

      const loadedUsers = [...(uRes.data ?? [])].sort((a, b) =>
        normalizeUserSortKey(a.id).localeCompare(normalizeUserSortKey(b.id))
      );
      const loadedWorkbooks = (wRes.data ?? []).map((row) => ({
        ...row,
        is_completed: Boolean(row.is_completed),
        is_hidden: Boolean(row.is_hidden),
      }));
      const loadedStatuses = (sRes.data ?? []).map((row) => ({
        workbook_id: String(row.workbook_id),
        user_id: String(row.user_id),
        status: (row.status as StatusValue) || 'unheard',
        note: row.note ?? '',
        liked: Boolean(row.liked),
      }));
      const loadedLogs = (lRes.data ?? []).map((row) => ({
        ...row,
        participant_ids: Array.isArray(row.participant_ids) ? row.participant_ids : [],
        is_finished_here: Boolean(row.is_finished_here),
      }));

      setUsers(loadedUsers);
      setWorkbooks(loadedWorkbooks);
      setStatuses(loadedStatuses);
      setLogs(loadedLogs);

      const savedUser =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(STORAGE_USER_KEY)
          : null;

      if (loadedUsers.length > 0) {
        const validSaved =
          savedUser && loadedUsers.some((u) => u.id === savedUser) ? savedUser : null;
        if (validSaved) {
          setCurrentUserId(validSaved);
          setEntryUserId(validSaved);
          setHasSelectedInitialUser(true);
        } else {
          setEntryUserId(loadedUsers[0].id);
          setHasSelectedInitialUser(false);
        }
      }

      const activeWorkbooks = loadedWorkbooks.filter(
        (w) => !w.is_completed && !w.is_hidden
      );
      if (activeWorkbooks.length > 0) {
        setLogWorkbookId((prev) =>
          activeWorkbooks.some((w) => w.id === prev) ? prev : activeWorkbooks[0].id
        );
      } else {
        setLogWorkbookId('');
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'データの読み込みに失敗しました';
      notify(message, true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const nextNotes: Record<string, string> = {};
    for (const wb of workbooks) {
      const found = statuses.find(
        (s) => s.workbook_id === wb.id && s.user_id === currentUserId
      );
      nextNotes[wb.id] = found?.note ?? '';
    }
    setNoteDrafts(nextNotes);
  }, [currentUserId, statuses, workbooks]);

  const handleSelectUser = (userId: string) => {
    setCurrentUserId(userId);
    setEntryUserId(userId);
    setHasSelectedInitialUser(true);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_USER_KEY, userId);
    }
  };

  const userNameMap = useMemo(() => {
    return new Map(users.map((u) => [u.id, u.name]));
  }, [users]);

  const logCountByWorkbookId = useMemo(() => {
    const map = new Map<string, number>();
    for (const lg of logs) {
      map.set(lg.workbook_id, (map.get(lg.workbook_id) ?? 0) + 1);
    }
    return map;
  }, [logs]);

  const getUserStatusRow = (workbookId: string, userId: string): UserStatusRow => {
    const found = statuses.find(
      (s) => s.workbook_id === workbookId && s.user_id === userId
    );
    return (
      found ?? {
        workbook_id: workbookId,
        user_id: userId,
        status: 'unheard',
        note: '',
        liked: false,
      }
    );
  };

  const upsertUserStatus = async (
    workbookId: string,
    userId: string,
    patch: Partial<Pick<UserStatusRow, 'status' | 'note' | 'liked'>>
  ) => {
    const current = getUserStatusRow(workbookId, userId);
    const updated: UserStatusRow = {
      workbook_id: workbookId,
      user_id: userId,
      status: patch.status ?? current.status,
      note: patch.note ?? current.note,
      liked: patch.liked ?? current.liked,
    };

    const { error } = await supabase.from('user_workbook_statuses').upsert(
      {
        workbook_id: updated.workbook_id,
        user_id: updated.user_id,
        status: updated.status,
        note: updated.note,
        liked: updated.liked,
      },
      { onConflict: 'workbook_id,user_id' }
    );

    if (error) {
      notify(`保存に失敗しました: ${error.message}`, true);
      return;
    }

    setStatuses((prev) => {
      const exists = prev.some(
        (s) => s.workbook_id === workbookId && s.user_id === userId
      );
      if (exists) {
        return prev.map((s) =>
          s.workbook_id === workbookId && s.user_id === userId ? updated : s
        );
      }
      return [...prev, updated];
    });
    notify('状態を保存しました');
  };

  // ① フィルタ＆ソート済み問題集（読切・非表示は除外）
  const filteredWorkbooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const candidateUsers =
      selectedMemberIds.length > 0 ? selectedMemberIds : users.map((u) => u.id);

    const list = workbooks.filter((wb) => {
      if (wb.is_hidden || wb.is_completed) return false;

      if (q) {
        const hitTitle = wb.title.toLowerCase().includes(q);
        const hitMemo = wb.memo.toLowerCase().includes(q);
        const hitNotes = statuses
          .filter((s) => s.workbook_id === wb.id)
          .some((s) => s.note.toLowerCase().includes(q));
        if (!hitTitle && !hitMemo && !hitNotes) return false;
      }

      if (filterMode === 'unheard_selected') {
        if (selectedMemberIds.length === 0) return false;
        const allSelectedUnheard = selectedMemberIds.every(
          (uid) => getUserStatusRow(wb.id, uid).status === 'unheard'
        );
        if (!allSelectedUnheard) return false;
      }

      if (filterMode === 'one_read') {
        const readCount = candidateUsers.filter(
          (uid) => getUserStatusRow(wb.id, uid).status === 'all'
        ).length;
        if (readCount !== 1) return false;
      }

      if (filterMode === 'has_liked') {
        const anyLiked = statuses.some((s) => s.workbook_id === wb.id && s.liked);
        if (!anyLiked) return false;
      }

      return true;
    });

    const getLikeCount = (wbId: string) =>
      statuses.filter((s) => s.workbook_id === wbId && s.liked).length;

    return [...list].sort((a, b) => {
      if (sortMode === 'most_liked') {
        const diff = getLikeCount(b.id) - getLikeCount(a.id);
        if (diff !== 0) return diff;
      }
      if (sortMode === 'my_status') {
        const sa = STATUS_ORDER_SCORE[getUserStatusRow(a.id, currentUserId).status];
        const sb = STATUS_ORDER_SCORE[getUserStatusRow(b.id, currentUserId).status];
        if (sa !== sb) return sa - sb;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    workbooks,
    statuses,
    users,
    searchQuery,
    filterMode,
    selectedMemberIds,
    sortMode,
    currentUserId,
  ]);

  // ③ 記録履歴：同一問題集は最新記録のみ表示し、未読切が上 → 新しい順
  const sortedLogs = useMemo(() => {
    const newestFirst = [...logs].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    const seenWorkbooks = new Set<string>();
    const uniqueLatestLogs: SessionLogRow[] = [];
    for (const log of newestFirst) {
      if (seenWorkbooks.has(log.workbook_id)) continue;
      seenWorkbooks.add(log.workbook_id);
      uniqueLatestLogs.push(log);
    }

    return uniqueLatestLogs.sort((a, b) => {
      if (a.is_finished_here !== b.is_finished_here) {
        return a.is_finished_here ? 1 : -1;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [logs]);

  const adminLogs = useMemo(() => {
    return [...logs].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [logs]);

  // ③ 対象の問題集選択肢：読切・非表示を除外し、登録日時が新しい順
  const selectableLogWorkbooks = useMemo(() => {
    return [...workbooks]
      .filter((wb) => !wb.is_completed && !wb.is_hidden)
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
  }, [workbooks]);

  const openEditModal = (wb: WorkbookRow) => {
    setEditingWorkbook(wb);
    setEditTitle(wb.title);
    setEditUrl(wb.url ?? '');
    setEditMemo(wb.memo ?? '');
  };

  const closeEditModal = () => {
    setEditingWorkbook(null);
    setEditTitle('');
    setEditUrl('');
    setEditMemo('');
  };

  const handleSaveWorkbookEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWorkbook) return;
    if (!editTitle.trim()) {
      notify('問題集タイトルを入力してください', true);
      return;
    }

    setSavingEdit(true);
    try {
      const res = await fetch(
        `/api/workbooks/${encodeURIComponent(editingWorkbook.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: editTitle.trim(),
            url: editUrl.trim(),
            memo: editMemo.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '更新に失敗しました');
      }

      setWorkbooks((prev) =>
        prev.map((item) =>
          item.id === editingWorkbook.id
            ? {
                ...item,
                title: editTitle.trim(),
                url: editUrl.trim(),
                memo: editMemo.trim(),
              }
            : item
        )
      );
      closeEditModal();
      notify('問題集を更新しました');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : '更新に失敗しました', true);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteWorkbook = async () => {
    if (!editingWorkbook) return;
    const hasLogs = (logCountByWorkbookId.get(editingWorkbook.id) ?? 0) > 0;
    if (hasLogs) {
      notify('問題集記録が存在するため削除できません', true);
      return;
    }

    setDeletingWorkbook(true);
    try {
      const res = await fetch(
        `/api/workbooks/${encodeURIComponent(editingWorkbook.id)}`,
        {
          method: 'DELETE',
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '削除に失敗しました');
      }

      setWorkbooks((prev) => prev.filter((item) => item.id !== editingWorkbook.id));
      closeEditModal();
      notify('問題集を削除しました');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : '削除に失敗しました', true);
    } finally {
      setDeletingWorkbook(false);
    }
  };

  const handleRegisterWorkbook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      notify('問題集タイトルを入力してください', true);
      return;
    }

    setSubmittingWorkbook(true);
    try {
      const res = await fetch('/api/workbooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle.trim(),
          url: newUrl.trim(),
          memo: newMemo.trim(),
          created_by: currentUserId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '登録に失敗しました');
      }

      setNewTitle('');
      setNewUrl('');
      setNewMemo('');
      await fetchAllData();
      setActiveTab('browse');

      if (data.discordWarning) {
        notify(`登録しましたが、通知に注意があります: ${data.discordWarning}`, true);
      } else {
        notify('問題集を登録しました');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : '登録に失敗しました', true);
    } finally {
      setSubmittingWorkbook(false);
    }
  };

  const handleAddLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!logWorkbookId) {
      notify('対象の問題集を選択してください', true);
      return;
    }
    if (!logEndPoint.trim()) {
      notify('終了地点を入力してください', true);
      return;
    }

    setSubmittingLog(true);
    try {
      const res = await fetch('/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workbook_id: logWorkbookId,
          end_point: logEndPoint.trim(),
          participant_ids: logParticipantIds,
          is_finished_here: logFinishedHere,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '記録に失敗しました');
      }

      setLogEndPoint('');
      setLogFinishedHere(false);
      await fetchAllData();

      if (data.discordWarning) {
        notify(`記録しましたが、通知に注意があります: ${data.discordWarning}`, true);
      } else {
        notify('記録しました');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : '記録に失敗しました', true);
    } finally {
      setSubmittingLog(false);
    }
  };

  const markWorkbookCompleted = async (wb: WorkbookRow) => {
    if (wb.is_completed) return;

    setWorkbooks((prev) =>
      prev.map((item) => (item.id === wb.id ? { ...item, is_completed: true } : item))
    );
    const { error } = await supabase
      .from('workbooks')
      .update({ is_completed: true })
      .eq('id', wb.id);
    if (error) {
      notify(`読切状態の更新に失敗しました: ${error.message}`, true);
      await fetchAllData();
    } else {
      notify('「読切」に設定しました');
    }
  };

  const toggleWorkbookHidden = async (wb: WorkbookRow) => {
    const nextHidden = !wb.is_hidden;
    setWorkbooks((prev) =>
      prev.map((item) => (item.id === wb.id ? { ...item, is_hidden: nextHidden } : item))
    );
    const { error } = await supabase
      .from('workbooks')
      .update({ is_hidden: nextHidden })
      .eq('id', wb.id);
    if (error) {
      notify(`表示状態の更新に失敗しました: ${error.message}`, true);
      await fetchAllData();
    } else {
      notify(nextHidden ? '「非表示」にしました' : '「表示」にしました');
    }
  };

  const handleEnterAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) {
      notify('管理者パスコードを入力してください', true);
      return;
    }

    setVerifyingAdmin(true);
    try {
      const res = await fetch('/api/admin/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'パスコードが正しくありません');
      }
      setVerifiedPasscode(passcodeInput);
      setActiveTab('admin');
      notify('管理者画面へ移動しました');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : '認証に失敗しました', true);
    } finally {
      setVerifyingAdmin(false);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    if (!verifiedPasscode) {
      notify('管理者パスコードの認証が必要です', true);
      return;
    }

    setDeletingLogId(logId);
    try {
      const res = await fetch(`/api/logs/${encodeURIComponent(logId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: verifiedPasscode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '削除に失敗しました');
      }
      setLogs((prev) => prev.filter((l) => l.id !== logId));
      notify('ログを削除しました');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : '削除に失敗しました', true);
    } finally {
      setDeletingLogId(null);
    }
  };

  const toggleSelectedMember = (uid: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const toggleLogParticipant = (uid: string) => {
    setLogParticipantIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <div className="rounded-sm border border-slate-200 bg-white px-6 py-5 text-sm text-slate-500">
          データを読み込み中...
        </div>
      </div>
    );
  }

  // 初回ユーザー選択画面
  if (!hasSelectedInitialUser) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-sm border border-slate-300 bg-white p-6 shadow-2xs">
          <h1 className="text-xl font-bold text-slate-900">
            ユーザーを選択してください
          </h1>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!entryUserId) return;
              handleSelectUser(entryUserId);
            }}
            className="mt-4 space-y-4"
          >
            <select
              id="initialUserSelect"
              aria-label="ユーザーを選択してください"
              value={entryUserId}
              onChange={(e) => setEntryUserId(e.target.value)}
              className="w-full rounded-sm border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-600 focus:outline-none"
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>

            <button
              type="submit"
              className="w-full rounded-sm bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              決定
            </button>
          </form>
        </div>
      </div>
    );
  }

  const currentUserName = userNameMap.get(currentUserId) ?? currentUserId;
  const editingLogCount = editingWorkbook
    ? logCountByWorkbookId.get(editingWorkbook.id) ?? 0
    : 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                問題集マネージャー
              </h1>
              <p className="text-xs text-slate-500">
                候補管理・ステータス共有・読んだ問題集ログ・Discord通知
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="currentUserSelect" className="text-xs font-medium text-slate-600">
                使用中ユーザー:
              </label>
              <select
                id="currentUserSelect"
                value={currentUserId}
                onChange={(e) => handleSelectUser(e.target.value)}
                className="rounded-sm border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 focus:border-indigo-600 focus:outline-none"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <nav className="mt-4 -mx-4 flex overflow-x-auto border-t border-slate-100 px-4 pt-2 gap-1">
            {[
              { key: 'browse', label: '① 問題集を探す' },
              { key: 'register', label: '② 新規問題集を登録' },
              { key: 'logs', label: '③ 読んだ問題集の記録・履歴' },
              { key: 'guide', label: '④ 使い方・管理者' },
            ].map((tab) => {
              const active =
                activeTab === tab.key || (tab.key === 'guide' && activeTab === 'admin');
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key as TabKey)}
                  className={`shrink-0 rounded-sm px-3.5 py-2 text-sm font-medium transition ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {(bannerMsg || errorMsg) && (
        <div className="mx-auto max-w-6xl px-4 pt-4">
          {errorMsg && (
            <div className="flex items-center justify-between rounded-sm border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="ml-3 text-xs underline"
              >
                閉じる
              </button>
            </div>
          )}
          {bannerMsg && !errorMsg && (
            <div className="flex items-center justify-between rounded-sm border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-900">
              <span>{bannerMsg}</span>
              <button
                type="button"
                onClick={() => setBannerMsg(null)}
                className="ml-3 text-xs underline"
              >
                閉じる
              </button>
            </div>
          )}
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6">
        {activeTab === 'browse' ? (
          /* ① 問題集を探す */
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <section className="space-y-4 rounded-sm border border-slate-200 bg-white p-4 xl:col-span-4 h-fit">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  キーワード検索
                </label>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="タイトル・メモ・補足メモで検索"
                  className="mt-1.5 w-full rounded-sm border border-slate-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    対象メンバー（{selectedMemberIds.length}名選択中）
                  </span>
                  <div className="flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedMemberIds([currentUserId])}
                      className="rounded-sm border border-slate-200 px-2 py-0.5 text-slate-600 hover:bg-slate-50"
                    >
                      自分のみ
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedMemberIds(users.map((u) => u.id))}
                      className="rounded-sm border border-slate-200 px-2 py-0.5 text-slate-600 hover:bg-slate-50"
                    >
                      全員
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedMemberIds([])}
                      className="rounded-sm border border-slate-200 px-2 py-0.5 text-slate-600 hover:bg-slate-50"
                    >
                      全解除
                    </button>
                  </div>
                </div>

                <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-52 overflow-y-auto rounded-sm border border-slate-100 bg-slate-50 p-2">
                  {users.map((u) => {
                    const checked = selectedMemberIds.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className={`flex cursor-pointer items-center gap-1.5 rounded-sm px-2 py-1 text-xs ${
                          checked
                            ? 'bg-indigo-100 font-medium text-indigo-900'
                            : 'text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectedMember(u.id)}
                          className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0 rounded-sm border-slate-300 text-indigo-600"
                        />
                        <span className="truncate">{u.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="filterSelect" className="block text-xs font-semibold text-slate-700">
                  表示フィルタ
                </label>
                <select
                  id="filterSelect"
                  value={filterMode}
                  onChange={(e) => setFilterMode(e.target.value as FilterKey)}
                  className="mt-1.5 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                >
                  <option value="all">すべて表示</option>
                  <option value="unheard_selected">選択メンバーの全員未読（「今後聞く予定あり」除く）</option>
                  <option value="one_read">1人だけ既読</option>
                  <option value="has_liked">「聞きたい」あり</option>
                </select>
              </div>

              <div>
                <label htmlFor="sortSelect" className="block text-xs font-semibold text-slate-700">
                  並び順
                </label>
                <select
                  id="sortSelect"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortKey)}
                  className="mt-1.5 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                >
                  <option value="newest">登録が新しい順</option>
                  <option value="most_liked">「聞きたい」が多い順</option>
                  <option value="my_status">自分の状態順</option>
                </select>
              </div>
            </section>

            <section className="space-y-4 xl:col-span-8">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-700">
                  候補一覧（{filteredWorkbooks.length}件）
                </h2>
                <button
                  type="button"
                  onClick={fetchAllData}
                  className="rounded-sm border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  最新データを再取得
                </button>
              </div>

              {filteredWorkbooks.length === 0 ? (
                <div className="rounded-sm border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  条件に一致する問題集がありません。
                </div>
              ) : (
                filteredWorkbooks.map((wb) => {
                  const myRow = getUserStatusRow(wb.id, currentUserId);
                  const likeCount = statuses.filter(
                    (s) => s.workbook_id === wb.id && s.liked
                  ).length;
                  const likedUsers = statuses
                    .filter((s) => s.workbook_id === wb.id && s.liked)
                    .map((s) => userNameMap.get(s.user_id) ?? s.user_id);

                  const wbLogs = logs.filter((l) => l.workbook_id === wb.id);
                  const latestLog = wbLogs[0];
                  const pastLogs = wbLogs.slice(1);
                  const isPastOpen = Boolean(expandedPastLogs[wb.id]);

                  const targetMembersForView =
                    selectedMemberIds.length > 0 ? selectedMemberIds : users.map((u) => u.id);

                  return (
                    <article
                      key={wb.id}
                      className="rounded-sm border border-slate-200 bg-white p-4 shadow-2xs"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="space-y-1">
                          <h3 className="text-base font-bold text-slate-900">{wb.title}</h3>
                          <p className="text-xs text-slate-500">
                            登録者: {userNameMap.get(wb.created_by) ?? wb.created_by}
                            {wb.created_at ? ` · ${formatDateOnly(wb.created_at)}` : ''}
                          </p>
                          {wb.url && (
                            <p className="break-all text-xs">
                              <a
                                href={wb.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-indigo-600 underline hover:text-indigo-800"
                              >
                                {wb.url}
                              </a>
                            </p>
                          )}
                          {wb.memo && (
                            <p className="mt-1 rounded-sm bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                              {wb.memo}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setLogWorkbookId(wb.id);
                              setActiveTab('logs');
                            }}
                            className="rounded-sm border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            履歴を記録
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditModal(wb)}
                            className="rounded-sm border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            編集
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              upsertUserStatus(wb.id, currentUserId, { liked: !myRow.liked })
                            }
                            className={`rounded-sm border px-3 py-1.5 text-xs font-semibold transition ${
                              myRow.liked
                                ? 'border-indigo-600 bg-indigo-600 text-white'
                                : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                            }`}
                          >
                            聞きたい ({likeCount})
                          </button>
                        </div>
                      </div>

                      {likedUsers.length > 0 && (
                        <p className="mt-2 text-xs text-slate-500">
                          「聞きたい」: {likedUsers.join('、')}
                        </p>
                      )}

                      <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 md:grid-cols-12">
                        <div className="md:col-span-4">
                          <label className="block text-xs font-medium text-slate-600">
                            自分の状態（{currentUserName}）
                          </label>
                          <select
                            value={myRow.status}
                            onChange={(e) =>
                              upsertUserStatus(wb.id, currentUserId, {
                                status: e.target.value as StatusValue,
                              })
                            }
                            className="mt-1 w-full rounded-sm border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-600 focus:outline-none"
                          >
                            <option value="unheard">未読</option>
                            <option value="planned">今後聞く予定あり</option>
                            <option value="partial">一部読んだ</option>
                            <option value="all">全部読んだ</option>
                          </select>
                        </div>

                        <div className="md:col-span-8">
                          <label className="block text-xs font-medium text-slate-600">
                            自分の補足メモ
                          </label>
                          <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                            <input
                              type="text"
                              value={noteDrafts[wb.id] ?? ''}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({ ...prev, [wb.id]: e.target.value }))
                              }
                              placeholder="例: 3R途中まで読んだ、難しめなど"
                              className="flex-1 rounded-sm border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-600 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                upsertUserStatus(wb.id, currentUserId, {
                                  note: noteDrafts[wb.id] ?? '',
                                })
                              }
                              className="rounded-sm bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-900"
                            >
                              メモ保存
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 border-t border-slate-100 pt-3">
                        <p className="mb-2 text-xs font-medium text-slate-600">
                          メンバー状態（{selectedMemberIds.length > 0 ? '選択中メンバー' : '全員'}）
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {targetMembersForView.map((uid) => {
                            const st = getUserStatusRow(wb.id, uid);
                            const badgeColor =
                              st.status === 'all'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : st.status === 'partial'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : st.status === 'planned'
                                ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                : 'bg-slate-50 text-slate-600 border-slate-200';

                            return (
                              <span
                                key={uid}
                                title={st.note ? `${userNameMap.get(uid)}: ${st.note}` : undefined}
                                className={`rounded-sm border px-2 py-0.5 text-xs ${badgeColor}`}
                              >
                                {userNameMap.get(uid) ?? uid}: {STATUS_LABELS[st.status]}
                                {st.note ? `（${st.note}）` : ''}
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      <div className="mt-3 border-t border-slate-100 pt-3">
                        {latestLog ? (
                          <div className="space-y-1.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-slate-50 px-2.5 py-2">
                              <div>
                                <span className="font-semibold text-slate-800">
                                  最新ログ: {latestLog.end_point}
                                </span>
                                {latestLog.is_finished_here && (
                                  <span className="ml-2 rounded-sm bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                                    読切
                                  </span>
                                )}
                                <p className="mt-0.5 text-slate-600">
                                  参加者:{' '}
                                  {latestLog.participant_ids.length > 0
                                    ? latestLog.participant_ids
                                        .map((pid) => userNameMap.get(pid) ?? pid)
                                        .join('、')
                                    : '記録なし'}
                                </p>
                              </div>

                              {pastLogs.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPastLogs((prev) => ({
                                      ...prev,
                                      [wb.id]: !prev[wb.id],
                                    }))
                                  }
                                  className="rounded-sm border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
                                >
                                  {isPastOpen
                                    ? '過去ログを閉じる'
                                    : `過去ログを表示 (${pastLogs.length}件)`}
                                </button>
                              )}
                            </div>

                            {isPastOpen && pastLogs.length > 0 && (
                              <div className="space-y-1 pl-2 border-l-2 border-slate-200">
                                {pastLogs.map((pl) => (
                                  <div
                                    key={pl.id}
                                    className="rounded-sm bg-slate-50/70 px-2.5 py-1.5 text-slate-600"
                                  >
                                    <span className="font-medium text-slate-800">{pl.end_point}</span>{' '}
                                    ／ 参加者:{' '}
                                    {pl.participant_ids.length > 0
                                      ? pl.participant_ids
                                          .map((pid) => userNameMap.get(pid) ?? pid)
                                          .join('、')
                                      : '記録なし'}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400">まだ読んだ記録はありません。</p>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </section>
          </div>
        ) : activeTab === 'register' ? (
          /* ② 新規問題集を登録 */
          <section className="mx-auto max-w-2xl rounded-sm border border-slate-200 bg-white p-6">
            <h2 className="text-base font-bold text-slate-900">新規問題集を登録</h2>

            <form onSubmit={handleRegisterWorkbook} className="mt-5 space-y-4">
              <div>
                <label htmlFor="wbTitle" className="block text-xs font-semibold text-slate-700">
                  問題集タイトル <span className="text-rose-600">*</span>
                </label>
                <input
                  id="wbTitle"
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="例: 第12回 早押しオープン問題集"
                  className="mt-1 w-full rounded-sm border border-slate-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="wbUrl" className="block text-xs font-semibold text-slate-700">
                  URL（任意）
                </label>
                <input
                  id="wbUrl"
                  type="url"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-sm border border-slate-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="wbMemo" className="block text-xs font-semibold text-slate-700">
                  概要・メモ（任意）
                </label>
                <textarea
                  id="wbMemo"
                  rows={3}
                  value={newMemo}
                  onChange={(e) => setNewMemo(e.target.value)}
                  placeholder="問題数・傾向・注意点など"
                  className="mt-1 w-full rounded-sm border border-slate-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700">
                  登録者
                </span>
                <div className="mt-1 rounded-sm border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">
                  {currentUserName}
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  disabled={submittingWorkbook}
                  className="rounded-sm bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {submittingWorkbook ? '登録中...' : '登録'}
                </button>
              </div>
            </form>
          </section>
        ) : activeTab === 'logs' ? (
          /* ③ 読んだ問題集の記録・履歴 */
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="space-y-4 rounded-sm border border-slate-200 bg-white p-5 lg:col-span-5 h-fit">
              <h2 className="text-base font-bold text-slate-900">読んだ記録を追記</h2>

              <form onSubmit={handleAddLog} className="space-y-4">
                <div>
                  <label htmlFor="logWbSelect" className="block text-xs font-semibold text-slate-700">
                    対象の問題集 <span className="text-rose-600">*</span>
                  </label>
                  <select
                    id="logWbSelect"
                    value={logWorkbookId}
                    onChange={(e) => setLogWorkbookId(e.target.value)}
                    disabled={selectableLogWorkbooks.length === 0}
                    className="mt-1 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none disabled:bg-slate-100"
                  >
                    {selectableLogWorkbooks.length === 0 ? (
                      <option value="">記録できる問題集がありません</option>
                    ) : (
                      selectableLogWorkbooks.map((wb) => (
                        <option key={wb.id} value={wb.id}>
                          {wb.title}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label htmlFor="logEndPoint" className="block text-xs font-semibold text-slate-700">
                    終了地点 <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="logEndPoint"
                    type="text"
                    required
                    value={logEndPoint}
                    onChange={(e) => setLogEndPoint(e.target.value)}
                    placeholder="終了地点のみの表記でOK（例: 3R-25、190）"
                    className="mt-1 w-full rounded-sm border border-slate-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">終了地点のみの表記でOK</p>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-700">
                    参加者（{logParticipantIds.length}名選択中）
                  </span>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto rounded-sm border border-slate-100 bg-slate-50 p-2">
                    {users.map((u) => {
                      const checked = logParticipantIds.includes(u.id);
                      return (
                        <label
                          key={u.id}
                          className={`flex cursor-pointer items-center gap-1.5 rounded-sm px-2 py-1 text-xs ${
                            checked
                              ? 'bg-indigo-100 font-medium text-indigo-900'
                              : 'text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleLogParticipant(u.id)}
                            className="rounded-sm border-slate-300 text-indigo-600"
                          />
                          <span className="truncate">{u.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={logFinishedHere}
                    onChange={(e) => setLogFinishedHere(e.target.checked)}
                    className="rounded-sm border-slate-300 text-indigo-600"
                  />
                  読切
                </label>

                <button
                  type="submit"
                  disabled={submittingLog || selectableLogWorkbooks.length === 0}
                  className="rounded-sm bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {submittingLog ? '記録中...' : '記録'}
                </button>
              </form>
            </section>

            <section className="space-y-2.5 lg:col-span-7">
              <h2 className="text-sm font-bold text-slate-900">記録履歴（{sortedLogs.length}件）</h2>
              {sortedLogs.length === 0 ? (
                <div className="rounded-sm border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                  まだ記録はありません。
                </div>
              ) : (
                sortedLogs.map((lg) => {
                  const wbTitle =
                    workbooks.find((w) => w.id === lg.workbook_id)?.title ?? lg.workbook_id;
                  const pNames =
                    lg.participant_ids.length > 0
                      ? lg.participant_ids.map((pid) => userNameMap.get(pid) ?? pid).join('、')
                      : '記録なし';

                  return (
                    <div
                      key={lg.id}
                      className="rounded-sm border border-slate-200 bg-white p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900">{wbTitle}</span>
                        <span className="rounded-sm bg-slate-100 px-2 py-0.5 font-semibold text-slate-800">
                          {lg.end_point}
                        </span>
                        {lg.is_finished_here && (
                          <span className="rounded-sm bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                            読切
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-slate-600">参加者: {pNames}</p>
                    </div>
                  );
                })
              )}
            </section>
          </div>
        ) : activeTab === 'guide' ? (
          /* ④ 使い方・管理者パスコード入口 */
          <section className="mx-auto max-w-2xl space-y-6 rounded-sm border border-slate-200 bg-white p-6 text-sm leading-relaxed text-slate-700">
            <div>
              <h2 className="text-base font-bold text-slate-900">使い方メモ</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-xs sm:text-sm">
                <li>最初に選択したユーザーはヘッダーからいつでも変更でき、新規登録の登録者にも反映されます。</li>
                <li>「① 問題集を探す」ではカード右上の「編集」からタイトル・URL・メモの修正や削除（記録がない問題集のみ）ができます。</li>
                <li>「② 新規問題集を登録」は問題集タイトルとURLが新着通知チャンネルへ送られます。</li>
                <li>「③ 読んだ問題集の記録・履歴」は同一問題集の最新記録のみを表示し、問題集タイトル・終了地点（読切時のみ「読切」、URLがあればURL）がログチャンネルへ送られます。</li>
              </ul>
            </div>

            <div className="border-t border-slate-200 pt-5">
              <h3 className="text-sm font-bold text-slate-900">管理者モードへ移動</h3>
              <p className="mt-1 text-xs text-slate-500">
                パスコードを入力すると、読切設定・表示/非表示切替・ログ削除ができる管理者画面へ移動します。
              </p>

              <form onSubmit={handleEnterAdmin} className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  type="password"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="管理者パスコードを入力"
                  className="flex-1 rounded-sm border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={verifyingAdmin}
                  className="rounded-sm bg-slate-800 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                >
                  {verifyingAdmin ? '確認中...' : '管理者画面へ'}
                </button>
              </form>
            </div>
          </section>
        ) : (
          /* 管理者管理画面（パスコード認証後） */
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-slate-200 bg-white p-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">管理者画面</h2>
                <p className="text-xs text-slate-500">
                  問題集の読切設定・表示/非表示切替・記録履歴の削除
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('guide')}
                className="rounded-sm border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                ④ へ戻る
              </button>
            </div>

            <section className="rounded-sm border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-bold text-slate-900">登録問題集の表示 / 非表示</h3>
              <div className="mt-2.5 divide-y divide-slate-100">
                {workbooks.map((wb) => (
                  <div
                    key={wb.id}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-slate-800">{wb.title}</span>
                      {wb.is_hidden && (
                        <span className="ml-2 rounded-sm bg-slate-200 px-1.5 py-0.5 text-[11px] text-slate-700">
                          非表示中
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleWorkbookHidden(wb)}
                      className={`shrink-0 rounded-sm border px-2.5 py-1 font-medium ${
                        wb.is_hidden
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {wb.is_hidden ? '表示にする' : '非表示にする'}
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-sm border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-bold text-slate-900">問題集の読切管理</h3>
              <div className="mt-2.5 divide-y divide-slate-100">
                {workbooks.map((wb) => (
                  <div
                    key={wb.id}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
                  >
                    <span className="font-medium text-slate-800">{wb.title}</span>
                    {wb.is_completed ? (
                      <span className="rounded-sm border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
                        読切済み
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => markWorkbookCompleted(wb)}
                        className="rounded-sm border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        読切にする
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">記録履歴の削除（{adminLogs.length}件）</h3>
              {adminLogs.length === 0 ? (
                <div className="rounded-sm border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                  まだ記録はありません。
                </div>
              ) : (
                adminLogs.map((lg) => {
                  const wbTitle =
                    workbooks.find((w) => w.id === lg.workbook_id)?.title ?? lg.workbook_id;
                  const pNames =
                    lg.participant_ids.length > 0
                      ? lg.participant_ids.map((pid) => userNameMap.get(pid) ?? pid).join('、')
                      : '記録なし';

                  return (
                    <div
                      key={lg.id}
                      className="flex flex-col gap-2 rounded-sm border border-slate-200 bg-white p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">{wbTitle}</span>
                          <span className="rounded-sm bg-slate-100 px-2 py-0.5 font-semibold text-slate-800">
                            {lg.end_point}
                          </span>
                          {lg.is_finished_here && (
                            <span className="rounded-sm bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                              読切
                            </span>
                          )}
                        </div>
                        <p className="text-slate-600">参加者: {pNames}</p>
                      </div>

                      <button
                        type="button"
                        disabled={deletingLogId === lg.id}
                        onClick={() => handleDeleteLog(lg.id)}
                        className="self-start sm:self-center rounded-sm border border-rose-200 bg-rose-50 px-2.5 py-1 font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        {deletingLogId === lg.id ? '削除中...' : '削除'}
                      </button>
                    </div>
                  );
                })
              )}
            </section>
          </div>
        )}
      </main>

      {/* 問題集 編集・削除モーダル */}
      {editingWorkbook && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="editModalTitle"
        >
          <div className="w-full max-w-lg rounded-sm border border-slate-300 bg-white p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 id="editModalTitle" className="text-base font-bold text-slate-900">
                登録問題集の編集
              </h2>
              <button
                type="button"
                onClick={closeEditModal}
                className="rounded-sm border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
              >
                閉じる
              </button>
            </div>

            <form onSubmit={handleSaveWorkbookEdit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="editWbTitle" className="block text-xs font-semibold text-slate-700">
                  問題集タイトル <span className="text-rose-600">*</span>
                </label>
                <input
                  id="editWbTitle"
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1 w-full rounded-sm border border-slate-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="editWbUrl" className="block text-xs font-semibold text-slate-700">
                  URL（リンク）
                </label>
                <input
                  id="editWbUrl"
                  type="url"
                  value={editUrl}
                  onChange={(e) => setEditUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-sm border border-slate-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="editWbMemo" className="block text-xs font-semibold text-slate-700">
                  概要・メモ
                </label>
                <textarea
                  id="editWbMemo"
                  rows={3}
                  value={editMemo}
                  onChange={(e) => setEditMemo(e.target.value)}
                  className="mt-1 w-full rounded-sm border border-slate-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div className="space-y-1">
                  <button
                    type="button"
                    disabled={editingLogCount > 0 || deletingWorkbook || savingEdit}
                    onClick={handleDeleteWorkbook}
                    className="rounded-sm border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    {deletingWorkbook ? '削除中...' : '削除'}
                  </button>
                  {editingLogCount > 0 && (
                    <p className="text-[11px] text-slate-500">
                      問題集記録（{editingLogCount}件）があるため削除できません
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeEditModal}
                    className="rounded-sm border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit || deletingWorkbook}
                    className="rounded-sm bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {savingEdit ? '保存中...' : '保存'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}