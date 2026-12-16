import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  History,
  Send,
  ShieldAlert,
  User,
  X,
} from 'lucide-react';
import { api } from '../client';

const PRIORITIES = ['CRITICA', 'ALTA', 'MEDIA', 'BAJA'];
const STATUSES = ['ABIERTO', 'EN_PROGRESO', 'ESPERANDO_INFO', 'RESUELTO', 'CERRADO'];

const STATUS_LABELS = {
  ABIERTO: 'Abierto',
  EN_PROGRESO: 'En progreso',
  ESPERANDO_INFO: 'Esperando info',
  RESUELTO: 'Resuelto',
  CERRADO: 'Cerrado',
};

const ALLOWED_TRANSITIONS = {
  ABIERTO: ['EN_PROGRESO', 'ESPERANDO_INFO', 'RESUELTO'],
  EN_PROGRESO: ['ESPERANDO_INFO', 'RESUELTO'],
  ESPERANDO_INFO: ['EN_PROGRESO', 'RESUELTO'],
  RESUELTO: ['CERRADO', 'EN_PROGRESO'],
  CERRADO: [],
};

const EVENT_LABELS = {
  CREATED: 'Ticket creado',
  STATUS_CHANGED: 'Cambio de estado',
  PRIORITY_CHANGED: 'Cambio de prioridad',
  COMMENT_ADDED: 'Actualización / Nota',
};

const PRIORITY_STYLES = {
  CRITICA: 'bg-red-100 text-red-800 border-red-200',
  ALTA: 'bg-orange-100 text-orange-800 border-orange-200',
  MEDIA: 'bg-amber-100 text-amber-800 border-amber-200',
  BAJA: 'bg-slate-100 text-slate-700 border-slate-200',
};

const STATUS_STYLES = {
  ABIERTO: 'bg-blue-100 text-blue-800',
  EN_PROGRESO: 'bg-indigo-100 text-indigo-800',
  ESPERANDO_INFO: 'bg-yellow-100 text-yellow-800',
  RESUELTO: 'bg-emerald-100 text-emerald-800',
  CERRADO: 'bg-slate-200 text-slate-700',
};

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-MX', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export default function TicketDetailDrawer({ ticket, onClose, onUpdated }) {
  const [events, setEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [eventsError, setEventsError] = useState('');

  const [status, setStatus] = useState(ticket.status);
  const [priority, setPriority] = useState(ticket.priority);
  const [assignedTo, setAssignedTo] = useState(ticket.assigned_to || '');
  const [actorName, setActorName] = useState('Agente Soporte');
  const [comment, setComment] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null); // { statusCode, message }
  const [saveSuccess, setSaveSuccess] = useState('');

  // Sincronizar formulario al cambiar de ticket seleccionado
  useEffect(() => {
    setStatus(ticket.status);
    setPriority(ticket.priority);
    setAssignedTo(ticket.assigned_to || '');
    setComment('');
    setSaveError(null);
    setSaveSuccess('');
  }, [ticket.id, ticket.status, ticket.priority, ticket.assigned_to]);

  // HU-04: Cargar bitácora cronológica del ticket
  useEffect(() => {
    let active = true;

    async function loadEvents() {
      setLoadingEvents(true);
      setEventsError('');
      try {
        const { data } = await api.get(`/tickets/${ticket.id}/events`);
        if (!active) return;
        setEvents(data.events || []);
      } catch (err) {
        if (!active) return;
        setEventsError(err.response?.data?.error || 'No se pudo cargar la bitácora de eventos.');
      } finally {
        if (active) setLoadingEvents(false);
      }
    }

    loadEvents();
    return () => {
      active = false;
    };
  }, [ticket.id, ticket.updated_at]);

  // HU-05: Enviar actualización validada con máquina de estados
  async function handleUpdate(e) {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess('');

    const trimmedAssigned = assignedTo.trim();
    const currentAssigned = (ticket.assigned_to || '').trim();
    const trimmedComment = comment.trim();
    const trimmedActor = actorName.trim();

    const payload = {
      actorName: trimmedActor || 'Agente Soporte',
      actorRole: 'SUPPORT',
      comment: trimmedComment,
    };

    if (status !== ticket.status) payload.status = status;
    if (priority !== ticket.priority) payload.priority = priority;
    if (trimmedAssigned !== currentAssigned) {
      payload.assignedTo = trimmedAssigned === '' ? null : trimmedAssigned;
    }

    if (
      payload.status === undefined &&
      payload.priority === undefined &&
      payload.assignedTo === undefined
    ) {
      setSaveError({
        statusCode: 400,
        message: 'Modifica al menos el estado, la prioridad o el responsable antes de guardar.',
      });
      return;
    }

    if (trimmedComment.length < 2) {
      setSaveError({
        statusCode: 400,
        message: 'El comentario justificativo es obligatorio (mínimo 2 caracteres).',
      });
      return;
    }

    setSaving(true);
    try {
      const { data } = await api.patch(`/tickets/${ticket.id}`, payload);
      const mergedTicket = {
        ...ticket,
        ...data.ticket,
      };
      setComment('');
      setSaveSuccess('Ticket actualizado y registrado en la bitácora.');
      onUpdated(mergedTicket);
    } catch (err) {
      const statusCode = err.response?.status || 500;
      const message =
        err.response?.data?.error || 'Error al actualizar el ticket. Revisa los datos enviados.';
      setSaveError({ statusCode, message });
    } finally {
      setSaving(false);
    }
  }

  const allowedNext = ALLOWED_TRANSITIONS[ticket.status] || [];

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/50 backdrop-blur-xs">
      {/* Fondo clicable para cerrar */}
      <div className="flex-1" onClick={onClose} />

      <aside className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Encabezado del Drawer */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-indigo-700">{ticket.folio}</span>
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  PRIORITY_STYLES[ticket.priority] || PRIORITY_STYLES.BAJA
                }`}
              >
                {ticket.priority}
              </span>
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  STATUS_STYLES[ticket.status] || 'bg-slate-100 text-slate-700'
                }`}
              >
                {STATUS_LABELS[ticket.status] || ticket.status}
              </span>
            </div>
            <h2 className="mt-1.5 text-base font-bold text-slate-900">{ticket.title}</h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar panel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Contenido con scroll */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* HU-04: Metadatos y descripción */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <p className="whitespace-pre-line text-sm text-slate-700">{ticket.description}</p>

            <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 text-xs sm:grid-cols-3">
              <div>
                <span className="block text-slate-400">Categoría</span>
                <span className="font-medium text-slate-800">{ticket.category_name}</span>
              </div>
              <div>
                <span className="block text-slate-400">Solicitante</span>
                <span className="font-medium text-slate-800">{ticket.requester_name}</span>
                {ticket.requester_contact && (
                  <span className="block text-slate-500">{ticket.requester_contact}</span>
                )}
              </div>
              <div>
                <span className="block text-slate-400">Responsable</span>
                <span className="font-medium text-slate-800">
                  {ticket.assigned_to || 'Sin asignar'}
                </span>
              </div>
              <div>
                <span className="block text-slate-400">Creado</span>
                <span className="font-medium text-slate-700">{formatDate(ticket.created_at)}</span>
              </div>
              <div>
                <span className="block text-slate-400">Actualizado</span>
                <span className="font-medium text-slate-700">{formatDate(ticket.updated_at)}</span>
              </div>
              <div>
                <span className="block text-slate-400">Resuelto</span>
                <span className="font-medium text-slate-700">{formatDate(ticket.resolved_at)}</span>
              </div>
            </div>
          </section>

          {/* HU-05: Gestión de estado, prioridad y responsable */}
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-bold text-slate-900">Actualizar incidencia</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {allowedNext.length > 0 ? (
                <>
                  Transiciones válidas desde <strong>{STATUS_LABELS[ticket.status]}</strong>:{' '}
                  {allowedNext.map((st) => STATUS_LABELS[st]).join(', ')}.
                </>
              ) : (
                <>Este ticket está cerrado y no admite cambios de estado.</>
              )}
            </p>

            <form onSubmit={handleUpdate} className="mt-4 space-y-3">
              {saveError && (
                <div
                  className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                    saveError.statusCode === 409
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {saveError.statusCode === 409 ? (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  )}
                  <div>
                    <span className="font-semibold">
                      {saveError.statusCode === 409
                        ? 'Regla de transición (HTTP 409): '
                        : 'Error al guardar: '}
                    </span>
                    {saveError.message}
                  </div>
                </div>
              )}

              {saveSuccess && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{saveSuccess}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Estado</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  >
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {STATUS_LABELS[st]}
                        {st === ticket.status ? ' (actual)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Prioridad
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  >
                    {PRIORITIES.map((pr) => (
                      <option key={pr} value={pr}>
                        {pr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Responsable asignado
                  </label>
                  <input
                    type="text"
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                    placeholder="Ej. Fabián Velázquez"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Quien realiza el cambio *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={actorName}
                    onChange={(e) => setActorName(e.target.value)}
                    placeholder="Nombre del agente"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Comentario justificativo *
                </label>
                <textarea
                  required
                  minLength={2}
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Describe el avance, motivo del cambio o solución aplicada..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {saving ? 'Guardando...' : 'Guardar actualización'}
                </button>
              </div>
            </form>
          </section>

          {/* HU-04: Bitácora cronológica de eventos */}
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <History className="h-4 w-4 text-indigo-600" />
                Bitácora de auditoría ({events.length})
              </h3>
              <span className="text-xs text-slate-400">Orden cronológico</span>
            </div>

            {loadingEvents ? (
              <p className="rounded-xl border border-slate-200 p-4 text-center text-xs text-slate-500">
                Cargando historial...
              </p>
            ) : eventsError ? (
              <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {eventsError}
              </p>
            ) : events.length === 0 ? (
              <p className="rounded-xl border border-slate-200 p-4 text-center text-xs text-slate-500">
                Sin eventos registrados.
              </p>
            ) : (
              <ol className="relative space-y-4 border-l-2 border-slate-200 pl-5">
                {events.map((ev) => (
                  <li key={ev.id} className="relative">
                    <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-indigo-600" />
                    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-800">
                          {EVENT_LABELS[ev.event_type] || ev.event_type}
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <Clock className="h-3 w-3" />
                          {formatDate(ev.created_at)}
                        </span>
                      </div>

                      {/* Badges de transición de estado o prioridad */}
                      {(ev.new_status || ev.new_priority) && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                          {ev.new_status && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                              {ev.previous_status ? (
                                <>
                                  <span>{STATUS_LABELS[ev.previous_status] || ev.previous_status}</span>
                                  <ArrowRight className="h-3 w-3 text-slate-400" />
                                </>
                              ) : null}
                              <strong>{STATUS_LABELS[ev.new_status] || ev.new_status}</strong>
                            </span>
                          )}
                          {ev.new_priority && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                              {ev.previous_priority ? (
                                <>
                                  <span>{ev.previous_priority}</span>
                                  <ArrowRight className="h-3 w-3 text-slate-400" />
                                </>
                              ) : null}
                              <strong>{ev.new_priority}</strong>
                            </span>
                          )}
                        </div>
                      )}

                      <p className="mt-2 text-sm text-slate-700">{ev.comment}</p>

                      <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-400">
                        <User className="h-3 w-3" />
                        <span>{ev.actor_name}</span>
                        <span>·</span>
                        <span className="uppercase">{ev.actor_role}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}