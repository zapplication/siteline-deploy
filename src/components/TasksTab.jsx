import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

export default function TasksTab({ siteId, userId, members }) {
  const [tasks, setTasks] = useState([])
  const [loading, setLoading] = useState(true)
  const [newTitle, setNewTitle] = useState('')
  const [newAssignee, setNewAssignee] = useState('')
  const [newDue, setNewDue] = useState('')
  const [adding, setAdding] = useState(false)
  const [filter, setFilter] = useState('open') // 'open' | 'done' | 'all'

  useEffect(() => {
    fetchTasks()

    // Realtime: new tasks added (e.g. auto-created from minutes)
    const channel = supabase
      .channel(`tasks-${siteId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks', filter: `site_id=eq.${siteId}` },
        () => fetchTasks()
      )
      .subscribe()

    return () => supabase.removeChannel(channel)
  }, [siteId])

  const fetchTasks = async () => {
    const { data, error } = await supabase
      .from('tasks')
      .select('id, title, status, source, due_date, completed_at, created_at, assigned_to, profiles!tasks_assigned_to_fkey(full_name)')
      .eq('site_id', siteId)
      .order('status', { ascending: true }) // open first
      .order('created_at', { ascending: true })
    if (!error) setTasks(data || [])
    setLoading(false)
  }

  const toggleTask = async (task) => {
    const isDone = task.status === 'done'
    await supabase
      .from('tasks')
      .update({
        status: isDone ? 'open' : 'done',
        completed_at: isDone ? null : new Date().toISOString(),
      })
      .eq('id', task.id)
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? { ...t, status: isDone ? 'open' : 'done', completed_at: isDone ? null : new Date().toISOString() }
          : t
      )
    )
  }

  const addTask = async (e) => {
    e.preventDefault()
    if (!newTitle.trim()) return
    setAdding(false)

    const { data: task, error } = await supabase
      .from('tasks')
      .insert({
        site_id: siteId,
        created_by: userId,
        assigned_to: newAssignee || null,
        title: newTitle.trim(),
        due_date: newDue || null,
        source: 'manual',
        status: 'open',
      })
      .select()
      .single()

    if (!error && task) {
      setTasks((prev) => [task, ...prev])
      setNewTitle('')
      setNewAssignee('')
      setNewDue('')

      // Notify assignee
      if (newAssignee) {
        await supabase.functions.invoke('send-push', {
          body: {
            userIds: [newAssignee],
            title: 'New task assigned to you',
            body: newTitle.trim(),
            url: `/site/${siteId}`,
            tag: `tasks-${siteId}`,
          },
        })
      }
    }
  }

  const filtered = tasks.filter((t) =>
    filter === 'all' ? true : t.status === filter
  )

  const openCount = tasks.filter((t) => t.status === 'open').length
  const doneCount = tasks.filter((t) => t.status === 'done').length
  const total = tasks.length
  const progress = total > 0 ? Math.round((doneCount / total) * 100) : 0

  if (loading) return <div className="tasks-loading">Loading tasks...</div>

  return (
    <div className="tasks-tab">
      {/* Progress bar */}
      {total > 0 && (
        <div className="tasks-progress">
          <div className="tasks-progress-bar">
            <div className="tasks-progress-fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="tasks-progress-label">
            <span>{doneCount} of {total} done</span>
            <span className="tasks-progress-pct">{progress}%</span>
          </div>
        </div>
      )}

      {/* Filter pills */}
      <div className="tasks-filters">
        {['open', 'done', 'all'].map((f) => (
          <button
            key={f}
            className={`tasks-filter-pill ${filter === f ? 'active' : ''}`}
            onClick={() => setFilter(f)}
          >
            {f === 'open' ? `Open (${openCount})` : f === 'done' ? `Done (${doneCount})` : 'All'}
          </button>
        ))}
      </div>

      {/* Add task button / form */}
      {!adding ? (
        <button className="tasks-add-btn" onClick={() => setAdding(true)}>
          + Add task
        </button>
      ) : (
        <form className="tasks-add-form" onSubmit={addTask}>
          <input
            autoFocus
            type="text"
            placeholder="Task description..."
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="tasks-input"
          />
          <div className="tasks-add-row">
            <select
              className="tasks-select"
              value={newAssignee}
              onChange={(e) => setNewAssignee(e.target.value)}
            >
              <option value="">Assign to...</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.full_name}</option>
              ))}
            </select>
            <input
              type="date"
              className="tasks-date"
              value={newDue}
              onChange={(e) => setNewDue(e.target.value)}
            />
          </div>
          <div className="tasks-add-actions">
            <button type="button" className="tasks-cancel" onClick={() => setAdding(false)}>Cancel</button>
            <button type="submit" className="tasks-save">Add task</button>
          </div>
        </form>
      )}

      {/* Task list */}
      <div className="tasks-list">
        {filtered.length === 0 && (
          <div className="tasks-empty">
            {filter === 'open' ? 'No open tasks. Tap + Add task to create one.' : 'No tasks here yet.'}
          </div>
        )}
        {filtered.map((task) => (
          <div
            key={task.id}
            className={`task-row ${task.status === 'done' ? 'done' : ''}`}
          >
            <button
              className={`task-check ${task.status === 'done' ? 'checked' : ''}`}
              onClick={() => toggleTask(task)}
            >
              {task.status === 'done' ? '✓' : ''}
            </button>
            <div className="task-body">
              <div className="task-title">{task.title}</div>
              <div className="task-meta">
                {task.profiles?.full_name && (
                  <span className="task-assignee">👤 {task.profiles.full_name}</span>
                )}
                {task.due_date && (
                  <span className="task-due">📅 {task.due_date}</span>
                )}
                {task.source === 'minutes' && (
                  <span className="task-source-pill">From minutes</span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
