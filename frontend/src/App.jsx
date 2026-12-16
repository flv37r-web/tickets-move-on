import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  History,
  Inbox,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Tags,
  Ticket,
  User,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from './client';

const PRIORITIES = ['CRITICA', 'ALTA', 'MEDIA', 'BAJA'];
const STATUSES = ['ABIERTO', 'EN_PROGRESO', 'ESPERANDO_INFO', 'RESUELTO', 'CERRADO'];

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
  COMMENT_ADDED: 'Comentario / Nota',
};

const INITIAL_FORM = {
  categoryId: '',
  requesterName: '',
  requesterContact: '',
  title: '',
  description: '',
  priority: 'MEDIA',
};

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-MX', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

// HU-10: Escapado RFC-4180 y generación de archivo CSV compatible con Excel (UTF-8 BOM)
function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function exportTicketsToCsv(ticketsList) {
  const headers = [
    'Folio',
    'Asunto',
    'Descripción',
    'Categoría',
    'Prioridad',
    'Estado',
    'Responsable',
    'Solicitante',
    'Contacto',
    'Creado',
    'Actualizado',
    'Resuelto',
  ];

  const rows = ticketsList.map((t) => [
    t.folio,
    t.title,
    t.description,
    t.category_name,
    t.priority,
    STATUS_LABELS[t.status] || t.status,
    t.assigned_to || 'Sin asignar',
    t.requester_name,
    t.requester_contact || '',
    formatDate(t.created_at),
    formatDate(t.updated_at),
    t.resolved_at ? formatDate(t.resolved_at) : '',
  ]);

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];

  const csvContent = '\uFEFF' + csvLines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const dateStamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.href = url;
  link.download = `tickets-move-on-${dateStamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function App() {
  const [health, setHealth] = useState({ status: 'checking', message: 'Verificando API...' });
  const [categories, setCategories] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [assignees, setAssignees] = useState([]);
  const [kpis, setKpis] = useState({
    open_count: 0,
    in_progress_count: 0,
    urgent_count: 0,
    resolved_count: 0,
    unassigned_count: 0,
  });

  const [filters, setFilters] = useState({
    status: '',
    priority: '',
    categoryId: '',
    assigned: '',
    q: '',
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // Modal de creación de ticket (HU-02)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdBanner, setCreatedBanner] = useState('');

  // Panel lateral de detalle, estado, comentarios y asignación (HU-04, HU-05, HU-07, HU-08)
  const [selectedTicket, setSelectedTicket] = useState(null);

  // Modal de administración del catálogo de categorías (HU-09)
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);

  // Cargar salud de la API y catálogo de categorías activas (HU-01 / HU-02)
  useEffect(() => {
    let active = true;

    async function loadBase() {
      try {
        const [healthRes, catRes] = await Promise.all([
          api.get('/health'),
          api.get('/categories'),
        ]);
        if (!active) return;
        setHealth({
          status: healthRes.data?.ok ? 'online' : 'offline',
          message: healthRes.data?.ok ? 'API conectada' : 'API sin respuesta',
        });
        setCategories(catRes.data?.categories || []);
      } catch {
        if (!active) return;
        setHealth({ status: 'offline', message: 'API desconectada' });
      }
    }

    loadBase();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  // Cargar tickets, KPIs y responsables según filtros activos (HU-03 / HU-06 / HU-08)
  useEffect(() => {
    let active = true;

    async function loadTickets() {
      setLoading(true);
      setError('');
      try {
        const params = {};
        if (filters.status) params.status = filters.status;
        if (filters.priority) params.priority = filters.priority;
        if (filters.categoryId) params.categoryId = filters.categoryId;
        if (filters.assigned) params.assigned = filters.assigned;
        if (filters.q.trim()) params.q = filters.q.trim();

        const { data } = await api.get('/tickets', { params });
        if (!active) return;
        setTickets(data.tickets || []);
        if (data.kpis) setKpis(data.kpis);
        if (Array.isArray(data.assignees)) setAssignees(data.assignees);
      } catch (err) {
        if (!active) return;
        setError(
          err.response?.data?.error ||
            'No se pudo conectar con el backend. Verifica que el servidor esté corriendo en http://localhost:3001.'
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    const timer = setTimeout(loadTickets, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [filters, reloadKey]);

  // Cerrar modales o panel lateral con Escape
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        if (isModalOpen) setIsModalOpen(false);
        else if (isCategoriesOpen) setIsCategoriesOpen(false);
        else if (selectedTicket) setSelectedTicket(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, isCategoriesOpen, selectedTicket]);

  function openNewTicketModal() {
    const firstCat = categories[0];
    setForm({
      ...INITIAL_FORM,
      categoryId: firstCat ? String(firstCat.id) : '',
      priority: firstCat ? firstCat.default_priority : 'MEDIA',
    });
    setFormError('');
    setIsModalOpen(true);
  }

  function handleCategoryChange(categoryId) {
    const selected = categories.find((c) => String(c.id) === String(categoryId));
    setForm((prev) => ({
      ...prev,
      categoryId,
      priority: selected ? selected.default_priority : prev.priority,
    }));
  }

  async function handleCreateTicket(e) {
    e.preventDefault();
    setSubmitting(true);
    setFormError('');

    try {
      const payload = {
        categoryId: Number(form.categoryId),
        requesterName: form.requesterName.trim(),
        requesterContact: form.requesterContact.trim() || null,
        title: form.title.trim(),
        description: form.description.trim(),
        priority: form.priority,
      };

      const { data } = await api.post('/tickets', payload);
      setIsModalOpen(false);
      setCreatedBanner(
        `Ticket ${data.ticket.folio} creado correctamente (${data.ticket.category_name} · prioridad ${data.ticket.priority}).`
      );
      setReloadKey((k) => k + 1);
    } catch (err) {
      setFormError(
        err.response?.data?.error ||
          'Revisa que los campos cumplan el mínimo de caracteres (título ≥ 3, descripción ≥ 5, solicitante ≥ 2).'
      );
    } finally {
      setSubmitting(false);
    }
  }

  function clearFilters() {
    setFilters({ status: '', priority: '', categoryId: '', assigned: '', q: '' });
  }

  function handleTicketUpdated(updatedTicket) {
    setSelectedTicket(updatedTicket);
    setReloadKey((k) => k + 1);
  }

  function handleExportCsv() {
    if (tickets.length === 0) return;
    exportTicketsToCsv(tickets);
    setCreatedBanner(
      `Se exportaron ${tickets.length} ${tickets.length === 1 ? 'incidencia' : 'incidencias'} a formato CSV.`
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Barra superior (HU-01, HU-02, HU-09) */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <Ticket className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">Tickets-move-on</h1>
              <p className="text-xs text-slate-500">Sistema de Gestión de Incidencias</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                health.status === 'online'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : health.status === 'offline'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-slate-100 text-slate-600'
              }`}
            >
              {health.status === 'online' ? (
                <Wifi className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              {health.message}
            </span>

            {/* HU-09: Acceso al gestor de categorías */}
            <button
              type="button"
              onClick={() => setIsCategoriesOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
            >
              <Tags className="h-4 w-4 text-slate-500" />
              Categorías
            </button>

            <button
              type="button"
              onClick={openNewTicketModal}
              disabled={categories.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Nuevo ticket
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* Banner de confirmación */}
        {createdBanner && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <div className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{createdBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setCreatedBanner('')}
              className="rounded p-1 hover:bg-emerald-100"
              aria-label="Cerrar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Tarjetas KPI (HU-06) */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            title="Abiertos"
            value={kpis.open_count}
            subtitle={
              kpis.unassigned_count > 0 ? `${kpis.unassigned_count} sin asignar` : 'Todos asignados'
            }
            icon={<Inbox className="h-5 w-5 text-blue-600" />}
            accent="bg-blue-50"
          />
          <KpiCard
            title="En progreso"
            value={kpis.in_progress_count}
            icon={<Clock className="h-5 w-5 text-indigo-600" />}
            accent="bg-indigo-50"
          />
          <KpiCard
            title="Urgentes activos"
            value={kpis.urgent_count}
            icon={<AlertTriangle className="h-5 w-5 text-red-600" />}
            accent="bg-red-50"
          />
          <KpiCard
            title="Resueltos / Cerrados"
            value={kpis.resolved_count}
            icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />}
            accent="bg-emerald-50"
          />
        </section>

        {/* Barra de filtros (HU-03 y HU-08) */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={filters.q}
                onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
                placeholder="Buscar folio, título, solicitante..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
            </div>

            <select
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 md:col-span-2"
            >
              <option value="">Todos los estados</option>
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABELS[st]}
                </option>
              ))}
            </select>

            <select
              value={filters.priority}
              onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 md:col-span-2"
            >
              <option value="">Todas las prioridades</option>
              {PRIORITIES.map((pr) => (
                <option key={pr} value={pr}>
                  {pr}
                </option>
              ))}
            </select>

            <select
              value={filters.categoryId}
              onChange={(e) => setFilters((f) => ({ ...f, categoryId: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 md:col-span-2"
            >
              <option value="">Todas las categorías</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>

            {/* HU-08: Filtro de cola por responsable */}
            <select
              value={filters.assigned}
              onChange={(e) => setFilters((f) => ({ ...f, assigned: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 md:col-span-2"
            >
              <option value="">Todos los responsables</option>
              <option value="unassigned">Sin asignar</option>
              {assignees.map((agent) => (
                <option key={agent} value={agent}>
                  {agent}
                </option>
              ))}
            </select>

            <div className="flex gap-2 md:col-span-1">
              <button
                type="button"
                onClick={clearFilters}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                title="Limpiar filtros"
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-2.5 py-2 text-slate-700 hover:bg-slate-50"
                title="Recargar datos"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </section>

        {/* Estado de error */}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Tabla de tickets (HU-03, HU-08, HU-10) */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-800">
                Incidencias registradas ({tickets.length})
              </h2>
              <p className="text-xs text-slate-500">
                Ordenadas por urgencia y fecha · Haz clic en un ticket para ver detalle, comentar o
                actualizar
              </p>
            </div>

            {/* HU-10: Exportación CSV de incidencias filtradas */}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={tickets.length === 0 || loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-indigo-600" />
              Exportar CSV
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Folio</th>
                  <th className="px-4 py-3">Asunto</th>
                  <th className="px-4 py-3">Categoría</th>
                  <th className="px-4 py-3">Prioridad</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Responsable</th>
                  <th className="px-4 py-3">Solicitante</th>
                  <th className="px-4 py-3">Creado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (
                  <tr>
                    <td colSpan="8" className="px-4 py-10 text-center text-slate-500">
                      Cargando tickets desde Supabase...
                    </td>
                  </tr>
                ) : tickets.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="px-4 py-10 text-center text-slate-500">
                      No hay tickets que coincidan con los filtros actuales.
                    </td>
                  </tr>
                ) : (
                  tickets.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedTicket(t)}
                      className="group cursor-pointer transition hover:bg-indigo-50/50"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-indigo-700">
                        {t.folio}
                      </td>
                      <td className="max-w-xs px-4 py-3">
                        <p className="truncate font-medium text-slate-900">{t.title}</p>
                        <p className="truncate text-xs text-slate-500">{t.description}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                        {t.category_name}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                            PRIORITY_STYLES[t.priority] || PRIORITY_STYLES.BAJA
                          }`}
                        >
                          {t.priority}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            STATUS_STYLES[t.status] || 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {STATUS_LABELS[t.status] || t.status}
                        </span>
                      </td>
                      {/* HU-08: Columna visible de responsable */}
                      <td className="whitespace-nowrap px-4 py-3 text-xs">
                        {t.assigned_to ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
                            <UserCheck className="h-3 w-3 text-indigo-600" />
                            {t.assigned_to}
                          </span>
                        ) : (
                          <span className="italic text-slate-400">Sin asignar</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                        <div>{t.requester_name}</div>
                        {t.requester_contact && (
                          <div className="text-xs text-slate-400">{t.requester_contact}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                        <div className="flex items-center justify-between gap-2">
                          <span>{formatDate(t.created_at)}</span>
                          <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500" />
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Modal para crear ticket (HU-02) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Registrar nuevo ticket</h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="space-y-4 p-5">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Categoría *
                  </label>
                  <select
                    required
                    value={form.categoryId}
                    onChange={(e) => handleCategoryChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Prioridad (sugerida por categoría)
                  </label>
                  <select
                    value={form.priority}
                    onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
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

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Solicitante *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={form.requesterName}
                    onChange={(e) => setForm((f) => ({ ...f, requesterName: e.target.value }))}
                    placeholder="Ej. Fabián Velázquez"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Contacto (opcional)
                  </label>
                  <input
                    type="text"
                    value={form.requesterContact}
                    onChange={(e) => setForm((f) => ({ ...f, requesterContact: e.target.value }))}
                    placeholder="correo@ejemplo.com o ext."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Título de la incidencia *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="Ej. Sin acceso a Wi-Fi en laboratorio 2"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Descripción *
                </label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Describe brevemente el problema y desde cuándo ocurre..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {submitting ? 'Guardando...' : 'Crear ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de gestión de categorías (HU-09) */}
      {isCategoriesOpen && (
        <CategoriesModal
          onClose={() => setIsCategoriesOpen(false)}
          onChanged={() => setReloadKey((k) => k + 1)}
        />
      )}

      {/* Panel lateral de detalle, actualización, comentarios y bitácora (HU-04, HU-05, HU-07, HU-08) */}
      {selectedTicket && (
        <TicketDetailDrawer
          ticket={selectedTicket}
          assignees={assignees}
          onClose={() => setSelectedTicket(null)}
          onUpdated={handleTicketUpdated}
        />
      )}
    </div>
  );
}

function KpiCard({ title, value, subtitle, icon, accent }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <p className="text-xs font-medium text-slate-500">{title}</p>
        <p className="mt-1 text-2xl font-bold text-slate-900">{value ?? 0}</p>
        {subtitle && <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>}
      </div>
      <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${accent}`}>
        {icon}
      </div>
    </div>
  );
}

function CategoriesModal({ onClose, onChanged }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [newName, setNewName] = useState('');
  const [newPriority, setNewPriority] = useState('MEDIA');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);

  async function fetchAllCategories() {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/categories', { params: { all: 'true' } });
      setItems(data.categories || []);
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo cargar el catálogo de categorías.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchAllCategories();
  }, []);

  async function handleCreateCategory(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      setError('El nombre de la categoría debe tener al menos 2 caracteres.');
      return;
    }

    setCreating(true);
    try {
      const { data } = await api.post('/categories', {
        name: trimmed,
        defaultPriority: newPriority,
      });
      setItems((prev) => [...prev, data.category]);
      setNewName('');
      setNewPriority('MEDIA');
      setSuccess(`Categoría "${data.category.name}" creada correctamente.`);
      onChanged();
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo crear la categoría.');
    } finally {
      setCreating(false);
    }
  }

  async function handleUpdateCategory(cat, patch) {
    setBusyId(cat.id);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.patch(`/categories/${cat.id}`, patch);
      setItems((prev) =>
        prev.map((item) => (item.id === cat.id ? { ...item, ...data.category } : item))
      );
      setSuccess(`Categoría "${data.category.name}" actualizada.`);
      onChanged();
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo actualizar la categoría.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Tags className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Catálogo de categorías</h2>
              <p className="text-xs text-slate-500">
                Crea nuevas categorías, ajusta su prioridad base o actívalas/desactívalas sin
                afectar el historial.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar catálogo"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {error}
            </div>
          )}
          {success && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {/* Formulario de alta (POST /api/categories) */}
          <form
            onSubmit={handleCreateCategory}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-12"
          >
            <div className="sm:col-span-6">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nueva categoría *
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ej. Seguridad Informática"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Prioridad base
              </label>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
              >
                {PRIORITIES.map((pr) => (
                  <option key={pr} value={pr}>
                    {pr}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end sm:col-span-3">
              <button
                type="submit"
                disabled={creating}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {creating ? 'Creando...' : 'Agregar'}
              </button>
            </div>
          </form>

          {/* Listado de categorías existentes */}
          {loading ? (
            <p className="py-6 text-center text-xs text-slate-500">Cargando categorías...</p>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No hay categorías registradas todavía.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
              {items.map((cat) => (
                <div
                  key={cat.id}
                  className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                    cat.is_active ? '' : 'bg-slate-50/80 opacity-75'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{cat.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          cat.is_active
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {cat.is_active ? 'Activa' : 'Inactiva'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      slug: <span className="font-mono">{cat.slug}</span> · {cat.ticket_count ?? 0}{' '}
                      {(cat.ticket_count ?? 0) === 1 ? 'ticket' : 'tickets'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Prioridad base de ${cat.name}`}
                      disabled={busyId === cat.id}
                      value={cat.default_priority}
                      onChange={(e) =>
                        handleUpdateCategory(cat, { defaultPriority: e.target.value })
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 disabled:opacity-50"
                    >
                      {PRIORITIES.map((pr) => (
                        <option key={pr} value={pr}>
                          {pr}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={busyId === cat.id}
                      onClick={() => handleUpdateCategory(cat, { isActive: !cat.is_active })}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                        cat.is_active
                          ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      {cat.is_active ? 'Desactivar' : 'Activar'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TicketDetailDrawer({ ticket, assignees, onClose, onUpdated }) {
  const [events, setEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [eventsError, setEventsError] = useState('');

  // Estado del formulario de actualización (HU-05 / HU-08)
  const [status, setStatus] = useState(ticket.status);
  const [priority, setPriority] = useState(ticket.priority);
  const [assignedTo, setAssignedTo] = useState(ticket.assigned_to || '');
  const [actorName, setActorName] = useState('Agente Soporte');
  const [comment, setComment] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [saveSuccess, setSaveSuccess] = useState('');

  // Estado del formulario de comentario independiente (HU-07)
  const [noteActor, setNoteActor] = useState('Agente Soporte');
  const [noteRole, setNoteRole] = useState('SUPPORT');
  const [noteText, setNoteText] = useState('');
  const [sendingNote, setSendingNote] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [noteSuccess, setNoteSuccess] = useState('');

  // Sincronizar campos al abrir otro ticket o recibir actualización
  useEffect(() => {
    setStatus(ticket.status);
    setPriority(ticket.priority);
    setAssignedTo(ticket.assigned_to || '');
    setComment('');
    setSaveError(null);
    setSaveSuccess('');
    setNoteError('');
    setNoteSuccess('');
  }, [ticket.id, ticket.status, ticket.priority, ticket.assigned_to]);

  // HU-04: Consultar bitácora cronológica de ticket_events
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

  // HU-05 / HU-08: Actualización atómica con máquina de estados y asignación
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

  // HU-07: Publicar comentario de seguimiento sin modificar estado ni prioridad
  async function handleAddComment(e) {
    e.preventDefault();
    setNoteError('');
    setNoteSuccess('');

    const trimmedText = noteText.trim();
    const trimmedAuthor = noteActor.trim();

    if (trimmedAuthor.length < 2) {
      setNoteError('Indica el nombre de quien comenta (mínimo 2 caracteres).');
      return;
    }
    if (trimmedText.length < 2) {
      setNoteError('Escribe una nota de al menos 2 caracteres.');
      return;
    }

    setSendingNote(true);
    try {
      const { data } = await api.post(`/tickets/${ticket.id}/comments`, {
        actorName: trimmedAuthor,
        actorRole: noteRole,
        comment: trimmedText,
      });
      setEvents((prev) => [...prev, data.event]);
      setNoteText('');
      setNoteSuccess('Comentario registrado en la bitácora.');
      onUpdated({
        ...ticket,
        updated_at: data.updated_at || new Date().toISOString(),
      });
    } catch (err) {
      setNoteError(err.response?.data?.error || 'No se pudo agregar el comentario.');
    } finally {
      setSendingNote(false);
    }
  }

  const allowedNext = ALLOWED_TRANSITIONS[ticket.status] || [];

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/50 backdrop-blur-xs">
      <div className="flex-1" onClick={onClose} />

      <aside className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Encabezado del panel */}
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

        {/* Cuerpo con scroll */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* HU-04: Metadatos y descripción completa */}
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

          {/* HU-05 y HU-08: Formulario de transición, prioridad y asignación */}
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
                    list="existing-assignees"
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                    placeholder="Ej. Fabián Velázquez (vacío = sin asignar)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                  <datalist id="existing-assignees">
                    {assignees.map((agent) => (
                      <option key={agent} value={agent} />
                    ))}
                  </datalist>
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

          {/* HU-07: Comentario de seguimiento independiente */}
          <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <MessageSquarePlus className="h-4 w-4 text-indigo-600" />
              Agregar comentario de seguimiento
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Registra notas técnicas o respuestas del solicitante sin modificar el estado actual.
            </p>

            <form onSubmit={handleAddComment} className="mt-3 space-y-3">
              {noteError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                  {noteError}
                </div>
              )}
              {noteSuccess && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{noteSuccess}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Autor *</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={noteActor}
                    onChange={(e) => setNoteActor(e.target.value)}
                    placeholder="Nombre de quien comenta"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Rol</label>
                  <select
                    value={noteRole}
                    onChange={(e) => setNoteRole(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                  >
                    <option value="SUPPORT">Agente de soporte</option>
                    <option value="USER">Solicitante</option>
                  </select>
                </div>
              </div>

              <div>
                <textarea
                  required
                  minLength={2}
                  rows={2}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Escribe un comentario o actualización de seguimiento..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sendingNote}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  {sendingNote ? 'Publicando...' : 'Publicar comentario'}
                </button>
              </div>
            </form>
          </section>

          {/* HU-04: Línea de tiempo de auditoría */}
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

                      {(ev.new_status || ev.new_priority) && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                          {ev.new_status && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                              {ev.previous_status && (
                                <>
                                  <span>
                                    {STATUS_LABELS[ev.previous_status] || ev.previous_status}
                                  </span>
                                  <ArrowRight className="h-3 w-3 text-slate-400" />
                                </>
                              )}
                              <strong>{STATUS_LABELS[ev.new_status] || ev.new_status}</strong>
                            </span>
                          )}
                          {ev.new_priority && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                              {ev.previous_priority && (
                                <>
                                  <span>{ev.previous_priority}</span>
                                  <ArrowRight className="h-3 w-3 text-slate-400" />
                                </>
                              )}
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
