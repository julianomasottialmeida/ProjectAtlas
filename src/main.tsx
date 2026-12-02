import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Background, Controls, Handle, MarkerType, MiniMap, NodeResizer, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Node, type NodeProps } from '@xyflow/react';
import { ArrowDownToLine, ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, CircleHelp, Clipboard, Cloud, Copy, Folder, GitFork, History, Layers, LogOut, Menu, Moon, Plus, Redo2, Search, Sun, Trash2, Undo2, X } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import { ApiError, api, categories, createId, descendants, fields, relations, type Card, type Graph, type Link, type Project, type Version } from './model';
import { download, exportGraph, selectGraph } from './export';
import { clearDraft, findDraft, writeDraft, type Draft } from './drafts';
import { categoryHelp, fieldHelp, originHelp, relationHelp } from './editorHelp';
import './style.css';

type SyncState = {repository: string; interval_minutes: number; status: 'pending' | 'synced' | 'error' | 'conflict'; synced_revision: number | null};
type RepositoryChanges = {before: string; after: string; added: string[]; modified: string[]; removed: string[]};
type DeleteTarget = {kind: 'card' | 'edge'; id: string};
const syncLabels = {pending: 'Aguardando sincronização', synced: 'Sincronizado', error: 'Falha de acesso ao GitHub', conflict: 'Conflito no arquivo remoto'};
type CardNode = Node<{card: Card; color: string; icon: string; children: number; diff?: 'added' | 'changed'; resize: (id: string, width: number, height: number, x: number, y: number) => void}, 'atlas'>;
const AtlasCard = memo(function AtlasCard({data, selected}: NodeProps<CardNode>) {
  return <div className="atlas-card" style={{borderTopColor: data.color}}>
    <NodeResizer isVisible={selected} minWidth={140} minHeight={80} maxWidth={10000} maxHeight={10000} onResizeEnd={(_, size) => data.resize(data.card.id, size.width, size.height, size.x, size.y)}/>
    <Handle type="target" position={Position.Left}/>
    <div className="card-type" style={{color: data.color}}>{data.icon} {data.card.category}{data.diff && <span className={'diff-label ' + data.diff}>{data.diff === 'added' ? 'Novo' : 'Alterado'}</span>}</div>
    <strong title={data.card.title}>{data.card.title}</strong>
    <small>{data.children ? data.children + ' quadrantes internos' : data.card.fields.Status || data.card.fields.Descrição || 'Sem descrição'}</small>
    <Handle type="source" position={Position.Right}/>
  </div>;
});
const nodeTypes = { atlas: AtlasCard };
const defaultCardTitle = 'Novo quadrante';
const colors = ['#6954db', '#377bc8', '#1a8770', '#a3529e', '#a56a1e'];
function diffItems<T extends {id: string}>(before: T[], after: T[]) {
  const old = new Map(before.map(item => [item.id, item]));
  const added: T[] = [];
  const changed: {before: T; after: T}[] = [];
  for (const item of after) {
    const prior = old.get(item.id);
    if (!prior) added.push(item);
    else if (JSON.stringify(prior) !== JSON.stringify(item)) changed.push({before: prior, after: item});
    old.delete(item.id);
  }
  return {added, changed, removed: [...old.values()]};
}
function IconButton({label, children, onClick, disabled}: {label: string; children: ReactNode; onClick: () => void; disabled?: boolean}) {
  return <button className="icon-button" aria-label={label} title={label} onClick={onClick} disabled={disabled}>{children}</button>;
}
function Brand() {
  return <div className="brand"><span><Layers size={19}/></span>ProjectAtlas</div>;
}
function Login({onLogin}: {onLogin: (email: string) => void}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try { onLogin((await api<{email: string}>('/login', 'POST', data)).email); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <main className="login"><form onSubmit={submit}><Brand/><h1>Entre no seu espaço</h1>
    <label>E-mail<input name="email" type="email" required autoComplete="username"/></label>
    <label>Senha<input name="password" type="password" required autoComplete="current-password"/></label>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
  </form></main>;
}
function App() {
  const [user, setUser] = useState<{email: string; privateMode?: boolean} | null | undefined>(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{email: string; privateMode?: boolean}>('/me').then(setUser).catch(e => {
      if (e instanceof ApiError && e.status === 401) setUser(null);
      else setError(e.message);
    });
  }, []);
  if (user === undefined) return <div className="login"><Brand/>{error && <p className="error" role="alert">{error}</p>}</div>;
  if (!user) return <Login onLogin={email => setUser({email})}/>;
  return <Workspace email={user.email} onLogout={user.privateMode ? undefined : () => setUser(null)}/>;
}
function Workspace({email, onLogout}: {email: string; onLogout?: () => void}) {
  const [projects, setProjects] = useState<Pick<Project, 'id' | 'name' | 'revision'>[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState('');
  const [dark, setDark] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const [create, setCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  const markDirty = useCallback((value: boolean) => { dirty.current = value; }, []);
  useEffect(() => {
    api<Project[]>('/projects').then(list => {
      setProjects(list);
      return list[0] ? api<Project>('/projects/' + list[0].id).then(setProject) : undefined;
    }).catch(e => setError(e.message));
  }, []);
  async function switchProject(id: string) {
    if (id === project?.id || busy) return;
    if (dirty.current && !window.confirm('Há alterações pendentes. Trocar de projeto mesmo assim?')) return;
    setBusy(true);
    try { setProject(await api<Project>('/projects/' + id)); dirty.current = false; setSidebar(false); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function addProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dirty.current && !window.confirm('Há alterações pendentes. Criar outro projeto mesmo assim?')) return;
    const name = new FormData(event.currentTarget).get('name');
    setBusy(true);
    try {
      const next = await api<Project>('/projects', 'POST', {name});
      setProjects(list => [next, ...list]);
      setProject(next); dirty.current = false; setCreate(false); setSidebar(false);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function logout() {
    if (dirty.current && !window.confirm('Há alterações pendentes. Sair mesmo assim?')) return;
    try { await api('/logout', 'POST', {}); onLogout?.(); }
    catch (e) { setError((e as Error).message); }
  }
  return <div className={'app' + (dark ? ' dark' : '')}>
    <aside className={'sidebar' + (sidebar ? ' open' : '')}>
      <Brand/>
      <div className="workspace-label">Espaço de trabalho</div>
      <div className="section-title">Projetos <IconButton label="Novo projeto" onClick={() => setCreate(true)}><Plus size={16}/></IconButton></div>
      <nav>{projects.map(item => <button key={item.id} className={project?.id === item.id ? 'project active' : 'project'} onClick={() => void switchProject(item.id)}><Folder size={16}/><span>{item.name}</span><ChevronRight size={14}/></button>)}</nav>
      <div className="account"><span className="avatar">{email.slice(0, 2).toUpperCase()}</span><span title={email}>{email}</span>{onLogout && <IconButton label="Sair" onClick={() => void logout()}><LogOut size={16}/></IconButton>}</div>
    </aside>
    <div className="main">
      <header className="workspace-header"><div className="breadcrumb"><IconButton label="Projetos" onClick={() => setSidebar(!sidebar)}><Menu size={18}/></IconButton><span>Projetos</span><ChevronRight size={15}/><strong>{project?.name || 'Espaço de trabalho'}</strong></div>
      <IconButton label={dark ? 'Tema claro' : 'Tema escuro'} onClick={() => setDark(!dark)}>{dark ? <Sun size={18}/> : <Moon size={18}/>}</IconButton></header>
      {error && <div className="banner error" role="alert">{error}<IconButton label="Fechar aviso" onClick={() => setError('')}><X size={16}/></IconButton></div>}
      {project ? <ReactFlowProvider key={project.id}><Board project={project} dark={dark} onDirty={markDirty}/></ReactFlowProvider> :
        <div className="empty"><span className="empty-icon"><Layers size={29}/></span><h1>Seu espaço de projetos</h1><p>Crie um projeto para organizar quadrantes, conexões e documentação.</p><button className="primary" onClick={() => setCreate(true)}><Plus size={17}/> Criar projeto</button></div>}
    </div>
    {create && <Modal title="Novo projeto" close={() => setCreate(false)}><form onSubmit={addProject}><label>Nome do projeto<input name="name" autoFocus required/></label><button disabled={busy} className="primary">Criar projeto</button></form></Modal>}
  </div>;
}
function Modal({title, close, children}: {title: string; close: () => void; children: ReactNode}) {
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [close]);
  return <div className="modal-overlay" onClick={close}><section className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={event => event.stopPropagation()}><div className="panel-title"><h2>{title}</h2><IconButton label="Fechar" onClick={close}><X size={18}/></IconButton></div>{children}</section></div>;
}
function Board({project, dark, onDirty}: {project: Project; dark: boolean; onDirty: (dirty: boolean) => void}) {
  const [graph, setGraph] = useState(project.graph);
  const [container, setContainer] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [deleteMenu, setDeleteMenu] = useState<DeleteTarget & {x: number; y: number}>();
  const deleteMenuRef = useRef<HTMLDivElement>(null);
  const checkingDelete = useRef(false);
  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState<'export' | 'history' | 'analysis' | 'categories' | 'github' | null>(null);
  const [status, setStatus] = useState('Salvo');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(project.revision);
  const [syncState, setSyncState] = useState<SyncState | null>(null);
  const [syncTargets, setSyncTargets] = useState<string[]>([]);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [repositories, setRepositories] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [repositoryDiff, setRepositoryDiff] = useState<RepositoryChanges>();
  const [comparingRepository, setComparingRepository] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [analysis, setAnalysis] = useState<{disconnected: string[]; incomplete: string[]; cycles: string[][]}>();
  const [measurements, setMeasurements] = useState<Record<string, {width: number; height: number}>>({});
  const [groupSelection, setGroupSelection] = useState<Set<string>>(() => new Set());
  const [drag, setDrag] = useState<Record<string, {x: number; y: number}>>({});
  const [showMiniMap, setShowMiniMap] = useState(false);
  const [snap, setSnap] = useState(false);
  const [recovery, setRecovery] = useState<Draft>();
  const [reference, setReference] = useState<{revision: number; graph: Graph}>();
  const [organizeFields, setOrganizeFields] = useState(false);
  const [exportScope, setExportScope] = useState('project');
  const [fieldFilter, setFieldFilter] = useState('');
  const undo = useRef<Graph[]>([]);
  const redo = useRef<Graph[]>([]);
  const clipboard = useRef<Card | null>(null);
  const saved = useRef(project.graph);
  const latest = useRef(project.graph);
  const currentRevision = useRef(project.revision);
  const saving = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dragStart = useRef<Graph | null>(null);
  const [draftId] = useState(createId);
  const draftQueue = useRef(Promise.resolve());
  const recoveredId = useRef<string | undefined>(undefined);
  const flow = useReactFlow<CardNode>();
  const card = graph.nodes.find(node => node.id === selected);
  const availableFields = [...new Set([...fields, ...Object.keys(card?.fields ?? {})])].filter(name => name !== 'Descrição');
  const orderedFields = [...new Set([...(card?.fieldOrder ?? []).filter(name => availableFields.includes(name)), ...availableFields])];
  const edge = graph.edges.find(link => link.id === selectedEdge);
  const parent = graph.nodes.find(node => node.id === container);
  const ineligibleParents = useMemo(() => card ? descendants(graph, card.id) : new Set<string>(), [graph.nodes, card?.id]);

  const flush = useCallback(async function flush() {
    if (!mounted.current || saving.current || latest.current === saved.current) return;
    const snapshot = latest.current;
    const base = currentRevision.current;
    draftQueue.current = draftQueue.current.then(() =>
      writeDraft({id: draftId, projectId: project.id, revision: base, graph: snapshot, updatedAt: Date.now()})).catch(() => {});
    saving.current = true;
    setStatus('Salvando…');
    let success = false;
    try {
      const response = await api<{revision: number}>('/projects/' + project.id, 'PUT', {graph: snapshot, revision: currentRevision.current});
      saved.current = snapshot;
      currentRevision.current = response.revision;
      const previousDraft = recoveredId.current;
      recoveredId.current = undefined;
      draftQueue.current = draftQueue.current.then(async () => {
        await clearDraft(draftId);
        if (previousDraft) await clearDraft(previousDraft);
      }).catch(() => {});
      success = true;
      if (mounted.current) {
        setRevision(response.revision);
        setError('');
        setStatus('Salvo');
        onDirty(latest.current !== saved.current);
      }
    } catch (e) {
      if (mounted.current) { setStatus('Pendente'); setError((e as Error).message); }
    } finally {
      saving.current = false;
      if (success && mounted.current && latest.current !== saved.current) void flush();
    }
  }, [project.id, onDirty, draftId]);

  useEffect(() => {
    mounted.current = true;
    let current = true;
    void findDraft(project.id).then(draft => { if (current) setRecovery(draft); }).catch(() => {});
    const warn = (event: BeforeUnloadEvent) => { if (latest.current !== saved.current) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => { current = false; mounted.current = false; clearTimeout(timer.current); window.removeEventListener('beforeunload', warn); };
  }, [project.id]);
  useEffect(() => {
    let active = true;
    const refresh = () => api<{repositories: string[]; sync: SyncState | null}>('/projects/' + project.id + '/github/sync')
      .then(value => { if (active) { setSyncState(value.sync); setSyncTargets(value.repositories); } });
    void refresh().catch(() => {});
    const interval = setInterval(() => { void refresh().catch(() => {}); }, 30000);
    return () => { active = false; clearInterval(interval); };
  }, [project.id]);
  const update = useCallback((next: Graph) => {
    latest.current = next;
    setGraph(next);
    onDirty(next !== saved.current);
    setStatus('Alterações pendentes');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 650);
  }, [flush, onDirty]);
  const rememberEdit = useCallback(() => {
    const size = latest.current.nodes.length + latest.current.edges.length;
    const keep = Math.max(1, Math.min(80, Math.floor(150000 / Math.max(1, size))));
    const start = Math.max(0, undo.current.length - keep + 1);
    undo.current = [...undo.current.slice(start), latest.current];
    redo.current = [];
  }, []);
  const change = useCallback((next: Graph, keepUndo = true) => {
    if (keepUndo) rememberEdit();
    update(next);
  }, [rememberEdit, update]);
  const patchCard = useCallback((id: string, patch: Partial<Card>, record = true) => {
    change({...latest.current, nodes: latest.current.nodes.map(node => node.id === id ? {...node, ...patch} : node)}, record);
  }, [change]);
  const resizeCard = useCallback((id: string, width: number, height: number, x: number, y: number) => {
    patchCard(id, {width: Math.round(width), height: Math.round(height), position: {x, y}});
    setDrag({});
  }, [patchCard]);
  function patchEdge(id: string, patch: Partial<Link>, record = true) {
    change({...latest.current, edges: latest.current.edges.map(link => link.id === id ? {...link, ...patch} : link)}, record);
  }
  function select(id: string | null) { setSelected(id); setSelectedEdge(null); }
  function navigate(id: string | null) { setContainer(id); select(null); setDeleteMenu(undefined); setGroupSelection(new Set()); setSearch(''); void flow.setViewport({x: 0, y: 0, zoom: 1}); }
  function newCard(copy?: Card) {
    const center = document.querySelector('.board-area')?.getBoundingClientRect();
    const position = center ? flow.screenToFlowPosition({x: center.left + center.width / 2 - 110, y: center.top + center.height / 2 - 48}) : {x: 30, y: 30};
    const next: Card = {...(copy || {title: defaultCardTitle, category: 'Funcionalidade', fields: {}, source: 'user' as const}), id: createId(), parentId: container, position};
    if (copy) next.title = copy.title + ' (cópia)';
    if (latest.current.nodes.some(n => n.parentId === container && Math.abs(n.position.x - position.x) < 20 && Math.abs(n.position.y - position.y) < 20)) {
      const offset = (latest.current.nodes.filter(n => n.parentId === container).length % 13) * 22;
      next.position = {x: position.x + offset, y: position.y + offset};
    }
    change({...latest.current, nodes: [...latest.current.nodes, next]});
    select(next.id);
  }
  const selection: DeleteTarget | undefined = card ? {kind: 'card', id: card.id} : edge ? {kind: 'edge', id: edge.id} : undefined;
  async function remove(target: DeleteTarget) {
    if (checkingDelete.current) return;
    setDeleteMenu(undefined);
    const current = latest.current;
    if (target.kind === 'edge') {
      const connection = current.edges.find(item => item.id === target.id);
      if (!connection) return;
      if ([connection.description, connection.conditions, connection.rules, connection.notes].some(text => text.trim()) &&
          !window.confirm('Esta conexão tem texto. Quer excluir a conexão e suas anotações?')) return;
      change({...current, edges: current.edges.filter(item => item.id !== target.id)});
    } else {
      const node = current.nodes.find(item => item.id === target.id);
      if (!node) return;
      const removed = descendants(current, node.id);
      const title = node.title.trim();
      const titled = title !== '' && title !== defaultCardTitle;
      const annotatedConnection = current.edges.some(item => (removed.has(item.from) || removed.has(item.to)) &&
        [item.description, item.conditions, item.rules, item.notes].some(text => text.trim()));
      let needsConfirmation = titled || Object.values(node.fields).some(text => text.trim()) || removed.size > 1 || annotatedConnection;
      if (!needsConfirmation && (saving.current || saved.current.nodes.some(item => item.id === node.id))) {
        checkingDelete.current = true;
        try {
          const files = await api<unknown[]>('/projects/' + project.id + '/cards/' + node.id + '/attachments');
          needsConfirmation = files.length > 0;
        } catch {
          needsConfirmation = true;
        } finally {
          checkingDelete.current = false;
        }
        if (!mounted.current) return;
        if (latest.current !== current) {
          setError('O mapa mudou durante a verificação. Selecione o quadrante e tente excluir novamente.');
          return;
        }
      }
      if (needsConfirmation && !window.confirm('Quer excluir o quadrante e suas conexões e mapas internos? Você pode usar Desfazer para recuperar.')) return;
      change({...current, nodes: current.nodes.filter(item => !removed.has(item.id)),
        edges: current.edges.filter(item => !removed.has(item.from) && !removed.has(item.to))});
    }
    select(null);
    setGroupSelection(new Set());
  }
  function openDeleteMenu(event: Pick<MouseEvent, 'preventDefault' | 'clientX' | 'clientY'>, target: DeleteTarget) {
    event.preventDefault();
    setSelected(target.kind === 'card' ? target.id : null);
    setSelectedEdge(target.kind === 'edge' ? target.id : null);
    setGroupSelection(new Set());
    setDeleteMenu({...target, x: Math.max(4, Math.min(event.clientX, window.innerWidth - 205)),
      y: Math.max(4, Math.min(event.clientY, window.innerHeight - 50))});
  }
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && deleteMenu) setDeleteMenu(undefined);
      if (event.key !== 'Delete' || event.repeat || event.defaultPrevented || !selection || panel ||
          document.querySelector('[aria-modal=true]') ||
          (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])'))) return;
      event.preventDefault();
      void remove(selection);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });
  useEffect(() => {
    if (!deleteMenu) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && !deleteMenuRef.current?.contains(event.target)) setDeleteMenu(undefined);
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('blur', close);
    function close() { setDeleteMenu(undefined); }
    return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('blur', close); };
  }, [deleteMenu]);
  function back() {
    const previous = undo.current.pop();
    if (!previous) return;
    redo.current.push(latest.current); update(previous);
  }
  function forward() {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(latest.current); update(next);
  }
  function finishDrag(moved: CardNode[]) {
    const positions = new Map(moved.map(item => [item.id, item.position]));
    const current = latest.current;
    let movedCount = 0;
    const nodes = current.nodes.map(item => {
      const position = positions.get(item.id);
      if (!position || (item.position.x === position.x && item.position.y === position.y)) return item;
      movedCount++;
      return {...item, position};
    });
    if (movedCount) change({...current, nodes});
    setDrag({});
  }
  const currentCards = useMemo(() => graph.nodes.filter(n => n.parentId === container), [graph.nodes, container]);
  const currentEdges = useMemo(() => {
    const shown = new Set(currentCards.map(n => n.id));
    return graph.edges.filter(e => shown.has(e.from) && shown.has(e.to));
  }, [graph.edges, currentCards]);
  const childCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of graph.nodes) {
      if (node.parentId) counts.set(node.parentId, (counts.get(node.parentId) ?? 0) + 1);
    }
    return counts;
  }, [graph.nodes]);
  const differences = useMemo(() => reference ? {
    nodes: diffItems(reference.graph.nodes, graph.nodes),
    edges: diffItems(reference.graph.edges, graph.edges)
  } : undefined, [reference, graph]);
  const diffNodes = useMemo(() => new Map([
    ...(differences?.nodes.added.map(node => [node.id, 'added'] as const) ?? []),
    ...(differences?.nodes.changed.map(({after}) => [after.id, 'changed'] as const) ?? [])
  ]), [differences]);
  const diffEdges = useMemo(() => new Set([
    ...(differences?.edges.added.map(link => link.id) ?? []),
    ...(differences?.edges.changed.map(({after}) => after.id) ?? [])
  ]), [differences]);
  const nodeData = useMemo(() => {
    const byCategory = new Map(graph.categories.map(category => [category.name, category]));
    return currentCards.map(n => {
      const category = byCategory.get(n.category);
      return {card: n, icon: category?.icon ?? '◆', color: category?.color ?? colors[Math.max(0, categories.indexOf(n.category)) % colors.length],
        children: childCounts.get(n.id) ?? 0, diff: diffNodes.get(n.id), resize: resizeCard};
    });
  }, [currentCards, graph.categories, childCounts, diffNodes, resizeCard]);
  const nodes: CardNode[] = useMemo(() => nodeData.map(data => {
    const n = data.card;
    return {
      id: n.id, type: 'atlas', position: drag[n.id] || n.position, width: n.width ?? 220, height: n.height ?? 95,
      selected: groupSelection.has(n.id) || n.id === selected, draggable: true, measured: measurements[n.id], data
    };
  }), [nodeData, drag, selected, groupSelection, measurements]);
  const flowEdges = useMemo(() => currentEdges.map(e => ({id: e.id, source: e.from, target: e.to, label: e.relation, selected: selectedEdge === e.id,
    className: diffEdges.has(e.id) ? 'diff-edge' : undefined,
    markerEnd: {type: MarkerType.ArrowClosed}, markerStart: e.bidirectional ? {type: MarkerType.ArrowClosed} : undefined})), [currentEdges, selectedEdge, diffEdges]);
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const matches = useMemo(() => {
    const results: Card[] = [];
    if (!query) return results;
    for (const node of graph.nodes) {
      if ([node.title, node.category, ...Object.values(node.fields)].some(value => value.toLocaleLowerCase().includes(query))) results.push(node);
      if (results.length === 30) break;
    }
    return results;
  }, [graph.nodes, query]);
  async function openGitHub() {
    setRepositoryDiff(undefined);
    setPanel('github');
    try {setRepositories(await api<string[]>('/github/repositories'));}
    catch (e) {setError((e as Error).message);}
  }
  async function compareRepository() {
    if (!card) return;
    setRepositoryDiff(undefined);
    setSyncError('');
    setComparingRepository(true);
    try { setRepositoryDiff(await api<RepositoryChanges>('/projects/' + project.id + '/github/changes?card=' + card.id)); }
    catch (e) { setSyncError((e as Error).message); }
    finally { setComparingRepository(false); }
  }
  async function configureSync(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const repository = syncState?.repository ?? data.get('sync-repo');
    const intervalMinutes = Number(data.get('sync-interval'));
    setSyncBusy(true); setSyncError('');
    try {
      setSyncState(await api<SyncState>('/projects/' + project.id + '/github/sync', 'PUT', {repository, intervalMinutes}));
    } catch (e) {setSyncError((e as Error).message);}
    finally {setSyncBusy(false);}
  }
  async function runSync() {
    if (latest.current !== saved.current || saving.current) {setSyncError('Aguarde o salvamento antes de sincronizar.'); return;}
    setSyncBusy(true); setSyncError('');
    try {
      setSyncState(await api<SyncState>('/projects/' + project.id + '/github/sync', 'POST', {}));
    } catch (e) {setSyncError((e as Error).message);}
    finally {setSyncBusy(false);}
  }
  async function importRepository(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (latest.current !== saved.current || saving.current) {setError('Aguarde o salvamento antes de importar.'); return;}
    const repository = new FormData(event.currentTarget).get('repository');
    setImporting(true);
    try {
      await api('/projects/' + project.id + '/github/import', 'POST', {repository, revision: currentRevision.current, parentId: container});
      const next = await api<Project>('/projects/' + project.id);
      currentRevision.current = next.revision; latest.current = next.graph; saved.current = next.graph;
      setGraph(next.graph); setRevision(next.revision); setPanel(null);
      undo.current = []; redo.current = [];
    } catch (e) {setError((e as Error).message);}
    finally {setImporting(false);}
  }
  async function openHistory() {
    setPanel('history');
    try { setVersions(await api<Version[]>('/projects/' + project.id + '/versions')); }
    catch (e) { setError((e as Error).message); }
  }
  async function restore(version: number) {
    if (latest.current !== saved.current || saving.current) { setError('Aguarde o salvamento antes de restaurar uma versão.'); return; }
    if (!window.confirm('Restaurar essa versão como uma nova revisão do projeto?')) return;
    try {
      const base = '/projects/' + project.id + '/versions/' + version;
      const snapshot = await api<{graph: Graph}>(base);
      const response = await api<{revision: number}>(base + '/restore', 'POST', {revision: currentRevision.current});
      currentRevision.current = response.revision; latest.current = snapshot.graph; saved.current = snapshot.graph;
      setGraph(snapshot.graph); setRevision(response.revision); setStatus('Salvo'); navigate(null); setPanel(null);
      undo.current = []; redo.current = [];
    } catch (e) { setError((e as Error).message); }
  }
  async function compare(version: number) {
    try {
      const snapshot = await api<{graph: Graph}>('/projects/' + project.id + '/versions/' + version);
      setReference({revision: version, graph: snapshot.graph});
      setPanel(null);
    } catch (e) { setError((e as Error).message); }
  }
  return <div className="editor" onKeyDown={event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey ||
        (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable=true]'))) return;
    if (event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) forward();
      else back();
    } else if (event.key.toLowerCase() === 'y') {
      event.preventDefault();
      forward();
    }
  }}>
    <div className="tool-row">
      <div className="tool-group"><button className="primary" onClick={() => newCard()}><Plus size={17}/> Quadrante</button>
      <IconButton label="Desfazer" onClick={back} disabled={!undo.current.length}><Undo2 size={17}/></IconButton>
      <IconButton label="Refazer" onClick={forward} disabled={!redo.current.length}><Redo2 size={17}/></IconButton>
      <IconButton label="Copiar quadrante" onClick={() => {clipboard.current = card || null;}} disabled={!card}><Copy size={16}/></IconButton>
      <IconButton label="Colar quadrante" onClick={() => {if (clipboard.current) newCard(clipboard.current);}}><Clipboard size={16}/></IconButton></div>
      <div className="search"><Search size={16}/><input aria-label="Buscar no projeto" placeholder="Buscar no projeto" value={search} onChange={event => setSearch(event.target.value)}/>
      {search.trim() && <div className="search-results">{matches.length ? matches.map(n => <button key={n.id} onClick={() => {navigate(n.parentId); select(n.id); void flow.setCenter(n.position.x + 110, n.position.y + 45, {zoom: 1});}}>{n.title}<small>{n.category}</small></button>) : <p>Nenhum quadrante encontrado</p>}</div>}</div>
      <div className="tool-group end">
        <button className="quiet" aria-pressed={snap} onClick={() => setSnap(!snap)}>Alinhar à grade</button>
        <button className="quiet" aria-pressed={showMiniMap} onClick={() => setShowMiniMap(!showMiniMap)}>Minimapa</button>
        <button className="quiet save" onClick={() => void flush()} title="Salvar agora">{status === 'Salvo' ? <Check size={16}/> : <Cloud size={16}/>} {status}</button>
        <IconButton label="Analisar mapa" onClick={() => {setPanel('analysis'); setAnalysis(undefined); void api<typeof analysis>('/projects/' + project.id + '/analysis').then(setAnalysis).catch(e => setError(e.message));}}><CircleHelp size={18}/></IconButton>
        <IconButton label={syncState ? "GitHub · " + syncLabels[syncState.status] : "GitHub"} onClick={() => void openGitHub()}><GitFork size={18}/></IconButton>
        <IconButton label="Histórico de versões" onClick={() => void openHistory()}><History size={18}/></IconButton>
        <button className="quiet export" onClick={() => setPanel('export')}><ArrowDownToLine size={17}/> Exportar <ChevronDown size={14}/></button>
      </div>
    </div>
    {recovery && <div className="banner" role="status"><span>Rascunho neste navegador · revisão {recovery.revision}</span><div className="inline-actions">
      <button className="quiet" onClick={() => download('rascunho-project-atlas.json', JSON.stringify(recovery, null, 2), 'application/json')}>Baixar rascunho</button>
      <button className="quiet" disabled={recovery.revision !== revision || graph !== saved.current} onClick={() => {
        recoveredId.current = recovery.id;
        change(recovery.graph);
        setRecovery(undefined);
      }}>Recuperar</button>
      <IconButton label="Fechar aviso do rascunho" onClick={() => setRecovery(undefined)}><X size={16}/></IconButton>
    </div></div>}
    {reference && differences && <div className="banner comparison"><div>
      <strong>Comparação com a revisão {reference.revision}</strong>
      <div>{differences.nodes.added.length} novos · {differences.nodes.changed.length} alterados · {differences.nodes.removed.length} removidos · {diffEdges.size + differences.edges.removed.length} conexões afetadas</div>
      {differences.nodes.removed.length > 0 && <details><summary>Quadrantes removidos</summary><ul>{differences.nodes.removed.slice(0, 100).map(node => <li key={node.id}>{node.title}</li>)}</ul></details>}
    </div><div className="inline-actions">
      <button className="quiet" onClick={() => download('alteracoes-project-atlas.json', JSON.stringify({
        from: reference.revision, to: revision, ...differences, categories: {before: reference.graph.categories, after: graph.categories}
      }, null, 2), 'application/json')}>Baixar diferenças</button>
      <IconButton label="Sair da comparação" onClick={() => setReference(undefined)}><X size={16}/></IconButton>
    </div></div>}
    {error && <div className="banner error" role="alert">{error}<div className="inline-actions">
      {graph !== saved.current && <button className="quiet" onClick={() => download('rascunho-project-atlas.json', JSON.stringify({projectId: project.id, revision, graph}, null, 2), 'application/json')}>Baixar rascunho</button>}
      <IconButton label="Fechar aviso" onClick={() => setError('')}><X size={16}/></IconButton></div></div>}
    <div className="board-layout">
      <div className="board-area">
        <div className="map-path">{parent ? <button onClick={() => navigate(parent.parentId)}><ArrowLeft size={15}/> {parent.title}</button> : <span><Layers size={15}/> Mapa principal</span>}</div>
        <ReactFlow nodes={nodes} edges={flowEdges}
          nodeTypes={nodeTypes} className={dark ? 'dark' : 'light'} deleteKeyCode={null} minZoom={0.09} maxZoom={3} fitView
          onlyRenderVisibleElements snapToGrid={snap} snapGrid={[22, 22]}
          onNodesChange={changes => {
            const entries = [...changes];
            if (entries.some(item => item.type === 'select')) {
              setGroupSelection(current => {
                const next = new Set(current);
                for (const item of entries) if (item.type === 'select') {
                  if (item.selected) next.add(item.id);
                  else next.delete(item.id);
                }
                return next;
              });
            }
            setMeasurements(current => {
              let next = current;
              for (const item of entries) {
                if (item.type !== 'dimensions' || !item.dimensions) continue;
                const {width, height} = item.dimensions;
                if (next[item.id]?.width === width && next[item.id]?.height === height) continue;
                if (next === current) next = {...current};
                next[item.id] = {width, height};
              }
              return next;
            });
            if (!entries.some(item => item.type === 'position')) return;
            setDrag(current => {
              const next = {...current};
              for (const item of entries) {
                if (item.type === 'position' && item.position && item.dragging) next[item.id] = item.position;
                if (item.type === 'position' && !item.dragging) delete next[item.id];
              }
              return next;
            });
          }}
          onNodeDragStart={() => {dragStart.current = latest.current;}}
          onNodeDragStop={(_, node, moved) => {
            if (dragStart.current) finishDrag(moved.length ? moved : [node]);
            dragStart.current = null;
          }}
          onSelectionDragStart={() => {select(null);}}
          onSelectionDragStop={(_, moved) => finishDrag(moved)}
          onNodeClick={(event, node) => select(event.ctrlKey || event.metaKey || event.shiftKey ? null : node.id)} onNodeDoubleClick={(_, node) => navigate(node.id)}
          onEdgeClick={(_, item) => {setSelectedEdge(item.id); setSelected(null); setGroupSelection(new Set());}}
          onNodeContextMenu={(event, node) => openDeleteMenu(event, {kind: 'card', id: node.id})}
          onEdgeContextMenu={(event, item) => openDeleteMenu(event, {kind: 'edge', id: item.id})}
          onPaneClick={() => {select(null); setGroupSelection(new Set());}}
          onConnect={connection => {
            const id = createId();
            change({...graph, edges: [...graph.edges, {id, from: connection.source, to: connection.target, relation: 'Depende de', bidirectional: false, description: '', conditions: '', rules: '', notes: ''}]});
            setSelected(null); setSelectedEdge(id);
          }}>
          <Background gap={22} size={1.2}/><Controls showInteractive={false}/>
          {showMiniMap && <MiniMap position="top-right" pannable zoomable nodeColor={node => String(node.data.color)}/>}
        </ReactFlow>
        {!currentCards.length && <div className="canvas-empty"><span className="empty-icon"><Layers size={27}/></span><h2>Este mapa está vazio</h2><p>Adicione um quadrante e conecte suas ideias.</p><button className="primary" onClick={() => newCard()}><Plus size={16}/> Adicionar quadrante</button></div>}
      </div>
      <aside className={'inspector' + (card || edge ? ' has-selection' : '')}>
        <div className="panel-title"><h2>{edge ? 'Conexão' : 'Propriedades'}</h2>{selection && <div className="inspector-actions">
          <button className="quiet danger" title="Del" aria-label={card ? 'Excluir quadrante' : 'Excluir conexão'} onClick={() => void remove(selection)}><Trash2 size={15}/> Excluir</button>
          <IconButton label="Fechar propriedades" onClick={() => select(null)}><X size={17}/></IconButton>
        </div>}</div>
        {card ? <div key={card.id} className="properties">
          <label>Nome<input value={card.title} onFocus={rememberEdit} onChange={e => patchCard(card.id, {title: e.target.value}, false)}/></label>
          {differences && diffNodes.get(card.id) === 'changed' && <details><summary>O que mudou neste quadrante</summary>
            {differences.nodes.changed.filter(item => item.after.id === card.id).map(({before, after}) => {
              const changedFields = [...new Set([...Object.keys(before.fields), ...Object.keys(after.fields)])].filter(name => before.fields[name] !== after.fields[name]);
              return <div key={card.id}>
                {before.title !== after.title && <p>Nome anterior <del>{before.title}</del></p>}
                {before.category !== after.category && <p>Categoria anterior <del>{before.category}</del></p>}
                {changedFields.map(name => <details key={name}><summary>{name}</summary><p><strong>Antes</strong></p><pre>{before.fields[name] || '—'}</pre><p><strong>Agora</strong></p><pre>{after.fields[name] || '—'}</pre></details>)}
                {!changedFields.length && before.title === after.title && before.category === after.category && <p>Confira as mudanças de posição, tamanho, mapa ou propriedades no arquivo de diferenças.</p>}
              </div>;
            })}
          </details>}
          <label>Categoria<select aria-label="Categoria" aria-describedby="category-help" value={card.category} onChange={e => patchCard(card.id, {category: e.target.value})}>{[...new Set([...categories, ...graph.categories.map(c => c.name), card.category])].map(category => <option key={category}>{category}</option>)}</select>
            <small id="category-help" className="editor-help">{Object.hasOwn(categoryHelp, card.category) ? categoryHelp[card.category] : 'Categoria personalizada deste projeto.'}</small>
          </label>
          <button className="quiet" onClick={() => setPanel('categories')}>Categorias personalizadas</button>
          <label>Identificador<input readOnly value={card.id}/></label>
          <label>Origem<select aria-label="Origem" aria-describedby="origin-help" value={card.source} onChange={e => patchCard(card.id, {source: e.target.value as Card['source']})}><option value="user">Usuário</option><option value="repository">Repositório</option><option value="ai">Sugestão de IA</option></select>
            <small id="origin-help" className="editor-help">Indica de onde veio a informação. {originHelp[card.source]}</small>
          </label>
          <label>Mapa pai<select aria-label="Mapa pai" aria-describedby="parent-help" value={card.parentId ?? ''} onChange={e => { const parentId = e.target.value || null; patchCard(card.id, {parentId}); navigate(parentId); select(card.id); }}>
            <option value="">Mapa principal</option>{graph.nodes.filter(n => !ineligibleParents.has(n.id)).map(n => <option key={n.id} value={n.id}>{n.title}</option>)}
          </select><small id="parent-help" className="editor-help">Escolhe onde este quadrante aparece. Use Mapa principal para deixar tudo no mesmo fluxograma. Selecione outro quadrante para colocá-lo dentro dele.</small></label>
          <button className="quiet" onClick={() => navigate(card.id)}>Abrir mapa interno <ArrowRight size={15}/></button>
          <label>Descrição<textarea aria-label="Descrição" aria-describedby="description-help" value={card.fields.Descrição || ''} onFocus={rememberEdit} onChange={e => patchCard(card.id, {fields: {...card.fields, Descrição: e.target.value}}, false)}/>
            <small id="description-help" className="editor-help">{fieldHelp.Descrição}</small>
          </label>
          <details open><summary>Campos do quadrante</summary>
          <p className="editor-help">Preencha só os campos que ajudam a entender esta etapa.</p>
          <button className="quiet organize" aria-pressed={organizeFields} onClick={() => setOrganizeFields(!organizeFields)}>{organizeFields ? 'Concluir organização' : 'Organizar campos'}</button>
          {orderedFields.map((name, index) => {
            const hidden = card.hiddenFields?.includes(name) ?? false;
            const move = (delta: number) => {
              const fieldOrder = [...orderedFields];
              [fieldOrder[index], fieldOrder[index + delta]] = [fieldOrder[index + delta], fieldOrder[index]];
              patchCard(card.id, {fieldOrder});
            };
            if (organizeFields) return <div className="field-order" key={name}><span>{name}</span>
              <IconButton label={'Subir ' + name} disabled={index === 0} onClick={() => move(-1)}>↑</IconButton>
              <IconButton label={'Descer ' + name} disabled={index === orderedFields.length - 1} onClick={() => move(1)}>↓</IconButton>
              <button className="quiet" onClick={() => patchCard(card.id, {hiddenFields: hidden ? card.hiddenFields?.filter(entry => entry !== name) : [...(card.hiddenFields ?? []), name]})}>{hidden ? 'Mostrar' : 'Ocultar'}</button>
            </div>;
            if (hidden) return null;
            return <details className="field" key={name}><summary>{name}</summary>
            <p id={'field-help-' + index} className="editor-help">{Object.hasOwn(fieldHelp, name) ? fieldHelp[name] : 'Use este campo para registrar uma informação específica deste quadrante.'}</p>
            <textarea aria-label={name} aria-describedby={'field-help-' + index} value={card.fields[name] || ''} onFocus={rememberEdit} onChange={e => patchCard(card.id, {fields: {...card.fields, [name]: e.target.value}}, false)}/>
            {!fields.includes(name) && <button className="quiet" onClick={() => {const next = {...card.fields}; delete next[name]; patchCard(card.id, {fields: next, fieldOrder: card.fieldOrder?.filter(entry => entry !== name), hiddenFields: card.hiddenFields?.filter(entry => entry !== name)});}}>Remover campo</button>}</details>;
          })}</details>
          <div><form className="inline-form" onSubmit={e => {e.preventDefault(); const form = e.currentTarget; const name = String(new FormData(form).get('field')).trim(); if (name && !fields.includes(name) && !Object.hasOwn(card.fields, name)) patchCard(card.id, {fields: {...card.fields, [name]: ''}}); form.reset();}}><input name="field" aria-label="Nome do campo personalizado" aria-describedby="custom-field-help" placeholder="Novo campo" required/><button className="quiet" aria-label="Adicionar campo"><Plus size={16}/></button></form>
          <p id="custom-field-help" className="editor-help">Cria um campo só para este quadrante. Escreva um nome, como Responsável, e clique em +.</p></div>
          <Attachments key={card.id} project={project.id} card={card.id} pending={status !== 'Salvo'}/>
          <button className="quiet" onClick={() => newCard(card)}><Copy size={15}/> Duplicar</button>
        </div> : edge ? <div key={edge.id} className="properties">
          <label>Relação<select aria-label="Relação" aria-describedby="relation-help" value={edge.relation} onChange={e => patchEdge(edge.id, {relation: e.target.value})}>{relations.map(rel => <option key={rel}>{rel}</option>)}</select>
            <small id="relation-help" className="editor-help">{Object.hasOwn(relationHelp, edge.relation) ? relationHelp[edge.relation] : 'Descreve o vínculo da origem para o destino.'}</small>
          </label>
          <label className="checkbox"><input type="checkbox" aria-describedby="direction-help" checked={edge.bidirectional} onChange={e => patchEdge(edge.id, {bidirectional: e.target.checked})}/> Bidirecional</label>
          <small id="direction-help" className="editor-help">Marque para mostrar uma seta em cada ponta, quando a relação vale nos dois sentidos.</small>
          {([['description', 'Descrição', 'Resuma o que esta seta representa.'],
            ['conditions', 'Condições', 'Diga quando seguir esta seta. Ex.: Pagamento aprovado.'],
            ['rules', 'Regras', 'Anote o que deve ser respeitado ao passar de uma etapa para a outra.'],
            ['notes', 'Observações', 'Acrescente detalhes úteis para quem ler o fluxo.']] as const).map(([key, label, help]) =>
            <label key={key}>{label}<textarea aria-label={label} aria-describedby={'connection-help-' + key} value={edge[key]} onFocus={rememberEdit} onChange={e => patchEdge(edge.id, {[key]: e.target.value}, false)}/>
              <small id={'connection-help-' + key} className="editor-help">{help}</small>
            </label>)}
          </div> :
          <div className="inspector-empty"><span className="empty-icon"><Layers size={21}/></span><p>Selecione um quadrante ou uma conexão para editar.</p><button className="quiet" onClick={() => setPanel('categories')}>Gerenciar categorias</button></div>}
      </aside>
    </div>
    {deleteMenu && <div className="editor-context-menu" ref={deleteMenuRef} style={{left: deleteMenu.x, top: deleteMenu.y}}>
      <button className="quiet danger" autoFocus onClick={() => void remove(deleteMenu)}>
        <Trash2 size={15}/> {deleteMenu.kind === 'card' ? 'Excluir quadrante' : 'Excluir conexão'} <kbd>Del</kbd>
      </button>
    </div>}
    <footer className="status-bar"><span>{graph.nodes.length} quadrantes · {graph.edges.length} conexões</span><span>Revisão {revision}</span></footer>
    {panel === 'export' && <Modal title="Exportar contexto para IA" close={() => setPanel(null)}>
      <label>Escopo<select value={exportScope} onChange={e => setExportScope(e.target.value)}><option value="project">Projeto completo</option><option value="module" disabled={!card}>Quadrante e mapas internos</option><option value="card" disabled={!card}>Quadrante selecionado</option><option value="dependencies" disabled={!card}>Dependências do quadrante</option></select></label>
      <label>Campos no Markdown<select value={fieldFilter} onChange={e => setFieldFilter(e.target.value)}><option value="">Todos</option>{['Regras de negócio', 'Problemas identificados', 'Melhorias desejadas', 'Funcionamento esperado'].map(name => <option key={name}>{name}</option>)}</select></label>
      <div className="inline-actions">{[['json','JSON'],['md','Markdown'],['mmd','Mermaid'],['svg','SVG'],['png','PNG'],['pdf','PDF'],['zip','ZIP']].map(([value, label]) => <button key={value} className="quiet" onClick={() => void exportGraph(value, {...project, revision}, selectGraph(graph, card?.id ?? null, exportScope), fieldFilter, exportScope === 'project' ? {...graph, nodes: currentCards, edges: currentEdges} : undefined).catch(e => setError(e.message))}>{label}</button>)}</div>
      <p className="muted">A exportação visual do projeto mostra o mapa aberto. JSON, Markdown, Mermaid e ZIP incluem a hierarquia selecionada.</p>
    </Modal>}
    {panel === 'github' && <Modal title="Integração com GitHub" close={() => {if (!importing) setPanel(null);}}>
      <p>Importa nomes e caminhos da árvore Git. Os quadrantes ficam marcados com a origem e o commit.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {repositories.length ? <form onSubmit={importRepository}><label>Repositório<select name="repository">{repositories.map(repo => <option key={repo}>{repo}</option>)}</select></label><button className="primary" disabled={importing}>{importing ? 'Importando…' : 'Importar para este mapa'}</button></form>
        : <p className="muted">Nenhum repositório autorizado nas configurações do servidor.</p>}
      {card?.source === 'repository' && card.fields.Links?.includes('/tree/') && <button className="quiet" disabled={comparingRepository} onClick={() => void compareRepository()}>
        {comparingRepository ? 'Comparando…' : 'Comparar com a estrutura atual do GitHub'}
      </button>}
      {repositoryDiff && <section>
        <h3>Arquivos entre {repositoryDiff.before.slice(0, 7)} e {repositoryDiff.after.slice(0, 7)}</h3>
        {([['added', 'Adicionados'], ['modified', 'Modificados'], ['removed', 'Removidos']] as const).map(([key, label]) =>
          <details key={key}><summary>{label} ({repositoryDiff[key].length})</summary><ul>{repositoryDiff[key].slice(0, 100).map(path => <li key={path}>{path}</li>)}</ul></details>)}
        <button className="quiet" onClick={() => download('mudancas-github.json', JSON.stringify(repositoryDiff, null, 2), 'application/json')}>Baixar lista completa</button>
      </section>}
      <h3>Sincronizar layout</h3>
      <p className="muted">Envia identificadores, posições, hierarquia e conexões para docs/project-atlas/project.json. Os textos livres e anexos ficam no banco.</p>
      {syncState && <p role="status">{syncLabels[syncState.status]}{syncState.synced_revision ? ` · Revisão ${syncState.synced_revision}` : ''}</p>}
      {syncState?.status === 'conflict' && <p className="error">Preserve a cópia externa e restaure no GitHub a última versão gerada pelo Atlas para retomar a sincronização.</p>}
      {syncError && <p className="error" role="alert">{syncError}</p>}
      {syncTargets.length > 0 || syncState ? <form onSubmit={configureSync}>
        <label>Destino<select name="sync-repo" required disabled={Boolean(syncState)} defaultValue={syncState?.repository ?? syncTargets[0]}>
          {[...new Set([...syncTargets, ...(syncState ? [syncState.repository] : [])])].map(repo => <option key={repo}>{repo}</option>)}</select></label>
        <label>Intervalo<select name="sync-interval" defaultValue={syncState?.interval_minutes ?? 0}>{[0, 5, 15, 30, 60, 360, 1440].map(value => <option key={value} value={value}>{value ? `${value} min` : 'Somente manual'}</option>)}</select></label>
        <div className="inline-actions"><button className="primary" disabled={syncBusy}>Salvar configuração</button>
        <button type="button" className="quiet" disabled={!syncState || syncBusy} onClick={() => void runSync()}>Sincronizar agora</button></div>
      </form> : <p className="muted">O servidor ainda não autorizou destinos de escrita.</p>}
    </Modal>}
    {panel === 'history' && <Modal title="Histórico de versões" close={() => setPanel(null)}>{versions.map(version => <div className="version" key={version.revision}><span>Revisão {version.revision}<small>{new Date(version.created_at).toLocaleString('pt-BR')}</small></span><button className="quiet" onClick={() => void compare(version.revision)}>Comparar</button><button className="quiet" disabled={version.revision === revision} onClick={() => void restore(version.revision)}>Restaurar</button></div>)}</Modal>}
    {panel === 'analysis' && <Modal title="Análise do mapa salvo" close={() => setPanel(null)}>
      {!analysis ? <p>Carregando…</p> : <><h3>Quadrantes desconectados</h3><p>{analysis.disconnected.map(id => graph.nodes.find(n => n.id === id)?.title || id).join(', ') || 'Nenhum'}</p><h3>Funcionalidades sem critérios de aceitação</h3><p>{analysis.incomplete.map(id => graph.nodes.find(n => n.id === id)?.title || id).join(', ') || 'Nenhuma'}</p><h3>Dependências circulares</h3>{analysis.cycles.length ? <ul>{analysis.cycles.map((cycle, index) => <li key={index}>{cycle.map(id => graph.nodes.find(n => n.id === id)?.title || id).join(' → ')}</li>)}</ul> : <p>Nenhuma</p>}</>}
    </Modal>}
    {panel === 'categories' && <Modal title="Categorias personalizadas" close={() => setPanel(null)}>
      {graph.categories.map(category => <div className="version" key={category.name}><span style={{color: category.color}}>{category.icon} {category.name}</span>{!graph.nodes.some(n => n.category === category.name) && <IconButton label={'Remover ' + category.name} onClick={() => change({...graph, categories: graph.categories.filter(c => c.name !== category.name)})}><Trash2 size={16}/></IconButton>}</div>)}
      <form onSubmit={e => { e.preventDefault(); const form = e.currentTarget; const data = new FormData(form); const name = String(data.get('name')).trim(); if (!name || [...categories, ...graph.categories.map(c => c.name)].includes(name)) return; change({...graph, categories: [...graph.categories, {name, color: String(data.get('color')), icon: String(data.get('icon'))}]}); form.reset(); }}>
        <label>Nome<input name="name" required/></label><label>Ícone<input name="icon" maxLength={12} placeholder="◆"/></label><label>Cor<input type="color" name="color" defaultValue="#6954db"/></label><button className="primary">Adicionar categoria</button>
      </form>
    </Modal>}
  </div>;
}
function Attachments({project, card, pending}: {project: string; card: string; pending: boolean}) {
  type FileEntry = {id: string; name: string; size: number};
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = '/projects/' + project + '/cards/' + card + '/attachments';
  useEffect(() => {
    if (pending) return;
    let current = true;
    api<FileEntry[]>(path).then(list => {if (current) setFiles(list);}).catch(e => {if (current) setError(e.message);});
    return () => { current = false; };
  }, [path, pending]);
  async function upload(file: File) {
    if (file.size > 2 * 1024 * 1024 || !file.size) { setError('Selecione um arquivo de até 2 MiB.'); return; }
    setBusy(true); setError('');
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const entry = await api<FileEntry>(path, 'POST', {name: file.name, data});
      setFiles(list => [...list, entry]);
    } catch (e) {setError((e as Error).message || 'Não foi possível ler o anexo.');}
    finally {setBusy(false);}
  }
  return <details><summary>Arquivos anexados ({files.length})</summary>
    <ul>{files.map(file => <li key={file.id}><a href={'/api' + path + '/' + file.id}>{file.name}</a> · {Math.ceil(file.size / 1024)} KiB</li>)}</ul>
    <label>Selecionar arquivo<input type="file" disabled={busy || pending} onChange={e => {const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file);}}/></label>
    {error && <p className="error" role="alert">{error}</p>}
  </details>;
}
createRoot(document.getElementById('root')!).render(<App/>);
