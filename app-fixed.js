// --- INITIALISATION & GESTION DE L'ÉTAT ---
document.addEventListener('DOMContentLoaded', initializeApplication);

let state = {
    token: null,
    username: null,
    userId: null,
    currentProject: null,
    projectData: [],
    annotations: {},
    reviewVotes: {},
    socket: null,
    pipelineStatusInterval: null,
    qualityChart: null,
};

function initializeApplication() {
    state.token = localStorage.getItem('analylit_token');
    state.username = localStorage.getItem('analylit_username');
    state.userId = localStorage.getItem('analylit_userId');

    if (state.token) {
        showApp();
        startApp();
    } else {
        autoLogin();
    }
    setupAuthEventListeners();
}

// --- GESTION DE L'AUTHENTIFICATION ---
async function autoLogin() {
    try {
        const response = await fetch('http://localhost:5000/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'admin', password: 'admin' })
        });
        if (!response.ok) throw new Error('Échec de la connexion auto');
        const data = await response.json();
        if (data.token) {
            handleSuccessfulLogin(data);
        } else {
            showAuth();
        }
    } catch (error) {
        console.error('Erreur auto-login:', error);
        showAuth();
    }
}

function setupAuthEventListeners() {
    document.getElementById('btnLogin')?.addEventListener('click', login);
    document.getElementById('btnRegister')?.addEventListener('click', register);
    document.getElementById('btnLogout')?.addEventListener('click', logout);
    document.getElementById('showRegister')?.addEventListener('click', () => toggleAuthView(false));
    document.getElementById('showLogin')?.addEventListener('click', () => toggleAuthView(true));
}

async function login() {
    const username = document.getElementById('loginUsername').value;
    const password = document.getElementById('loginPassword').value;
    if (!username || !password) return showToast("Veuillez remplir tous les champs", "error");

    try {
        const response = await fetch('http://localhost:5000/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await response.json();
        if (data.token) {
            handleSuccessfulLogin(data);
            showToast("Connexion réussie", "success");
        } else {
            showToast(data.message || "Échec de la connexion", "error");
        }
    } catch (error) {
        showToast("Erreur de connexion au serveur", "error");
    }
}

async function register() {
    const username = document.getElementById('registerUsername').value;
    const password = document.getElementById('registerPassword').value;
    if (!username || !password) return showToast("Veuillez remplir tous les champs", "error");

    try {
        const response = await fetch('http://localhost:5000/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await response.json();
        if (response.ok) {
            showToast("Inscription réussie ! Veuillez vous connecter.", "success");
            toggleAuthView(true);
        } else {
            showToast(data.message || "Échec de l'inscription", "error");
        }
    } catch (error) {
        showToast("Erreur de connexion au serveur", "error");
    }
}

function handleSuccessfulLogin(data) {
    localStorage.setItem('analylit_token', data.token);
    localStorage.setItem('analylit_username', data.username);
    localStorage.setItem('analylit_userId', data.user_id);
    state.token = data.token;
    state.username = data.username;
    state.userId = data.user_id;
    showApp();
    startApp();
}

function logout() {
    localStorage.clear();
    state = { ...state, token: null, username: null, userId: null, currentProject: null, projectData: [] };
    if (state.socket) state.socket.disconnect();
    window.location.reload(); // Recharger pour nettoyer l'état complètement
}

function showApp() {
    document.getElementById('appContainer').classList.remove('hidden');
    document.getElementById('authContainer').classList.add('hidden');
    document.getElementById('currentUser').textContent = `Utilisateur: ${state.username}`;
}

function showAuth() {
    document.getElementById('appContainer').classList.add('hidden');
    document.getElementById('authContainer').classList.remove('hidden');
}

function toggleAuthView(isLogin) {
    document.getElementById('loginView').classList.toggle('hidden', !isLogin);
    document.getElementById('registerView').classList.toggle('hidden', isLogin);
}

// --- DÉMARRAGE DE L'APPLICATION PRINCIPALE ---
function startApp() {
    setupAppEventListeners();
    connectWebSocket();
    loadProjects();
    loadOllamaModels();
    switchSection('projects');
}

// --- GESTION DES ÉVÉNEMENTS ---
function setupAppEventListeners() {
    document.querySelectorAll('.sidebar__link').forEach(link => {
        link.addEventListener('click', e => {
            e.preventDefault();
            switchSection(e.target.dataset.section);
        });
    });
    document.getElementById('btnNewProject')?.addEventListener('click', () => openModal('projectModal'));
    document.getElementById('projectModalCloseBtn')?.addEventListener('click', () => closeModal('projectModal'));
    document.getElementById('btnCreateProject')?.addEventListener('click', createProject);
    document.getElementById('projectList')?.addEventListener('click', handleProjectListClick);
    document.getElementById('pmidSource')?.addEventListener('change', togglePmidInput);
    document.getElementById('btnStartExtraction')?.addEventListener('click', startExtraction);
    document.getElementById('filterText')?.addEventListener('input', applyTableFilters);
    document.getElementById('btnGenerateDiscussion')?.addEventListener('click', generateDiscussion);
    document.getElementById('btnGenerateGraph')?.addEventListener('click', generateKnowledgeGraph);
}

// --- WEBSOCKETS ---
function connectWebSocket() {
    if (state.socket && state.socket.connected) return;
    try {
        state.socket = io('http://localhost:5000');
        state.socket.on('connect', () => console.log('Connecté au serveur WebSocket.'));
        state.socket.on('pipeline_update', (data) => {
            if (state.currentProject && data.project_id === state.currentProject.id) {
                updatePipelineStatus(data);
            }
        });
        state.socket.on('pipeline_completed', (data) => {
            if (state.currentProject && data.project_id === state.currentProject.id) {
                showToast("Pipeline terminé avec succès!", "success");
                clearInterval(state.pipelineStatusInterval);
                loadProjects(); // Mettre à jour le statut dans la liste
            }
        });
    } catch (error) {
        console.error('Erreur initialisation WebSocket:', error);
    }
}

// --- GESTION DES PROJETS ---
async function loadProjects() {
    try {
        const projects = await fetchAuthenticated('/projects');
        const projectList = document.getElementById('projectList');
        if (!projectList) return;
        projectList.innerHTML = '';
        if (projects.length === 0) {
            projectList.innerHTML = `<tr><td colspan="5" class="text-center p-4">Aucun projet. Créez-en un !</td></tr>`;
            return;
        }
        projects.forEach(project => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${project.name}</td>
                <td>${project.owner_name || 'Inconnu'}</td>
                <td>${new Date(project.created_at).toLocaleDateString()}</td>
                <td><span class="status status--${project.status}">${getStatusText(project.status)}</span></td>
                <td>
                    <button class="btn btn--sm btn--outline" data-action="select" data-project-id="${project.id}">Sélectionner</button>
                    ${project.status === 'complete' ? `<button class="btn btn--sm btn--primary" data-action="view-results" data-project-id="${project.id}">Résultats</button>` : ''}
                </td>`;
            projectList.appendChild(row);
        });
    } catch (error) {
        console.error('Erreur chargement des projets:', error);
    }
}

async function createProject() {
    const projectName = document.getElementById('projectName').value.trim();
    if (!projectName) return showToast("Veuillez entrer un nom de projet", "error");
    try {
        await fetchAuthenticated('/projects', {
            method: 'POST',
            body: JSON.stringify({ name: projectName })
        });
        closeModal('projectModal');
        document.getElementById('projectName').value = '';
        loadProjects();
        showToast("Projet créé avec succès", "success");
    } catch (error) {
        console.error('Erreur création projet:', error);
    }
}

function handleProjectListClick(event) {
    const { action, projectId } = event.target.dataset;
    if (!action || !projectId) return;
    if (action === 'select') selectProject(projectId);
    if (action === 'view-results') viewProjectResults(projectId);
}

async function selectProject(projectId) {
    try {
        const project = await fetchAuthenticated(`/projects/${projectId}`);
        state.currentProject = project;
        document.getElementById('currentProjectHeader').textContent = `Projet: ${project.name}`;
        document.getElementById('extractionConfigContainer').classList.remove('hidden');
        document.getElementById('noProjectSelectedMessage').classList.add('hidden');
        if (state.socket && state.socket.connected) {
            state.socket.emit('join_project', { project_id: projectId });
        }
        showToast(`Projet "${project.name}" sélectionné`, "success");
        switchSection('ai-extraction');
    } catch (error) {
        console.error('Erreur sélection projet:', error);
    }
}

// --- EXTRACTION & PIPELINE ---
async function startExtraction() {
    if (!state.currentProject) return showToast("Veuillez sélectionner un projet", "error");
    const pmids = document.getElementById('pmidTextarea').value.split('\n').map(p => p.trim()).filter(p => /^\d+$/.test(p));
    if (pmids.length === 0) return showToast("Veuillez fournir des PMIDs valides.", "error");
    const model = document.getElementById('aiModel').value;

    try {
        await fetchAuthenticated(`/projects/${state.currentProject.id}/run`, {
            method: 'POST',
            body: JSON.stringify({ pmids, model })
        });
        showToast("Lancement du pipeline...", "info");
        startStatusPolling();
    } catch (error) {
        console.error("Erreur lancement extraction:", error);
    }
}

function startStatusPolling() {
    if (state.pipelineStatusInterval) clearInterval(state.pipelineStatusInterval);
    state.pipelineStatusInterval = setInterval(async () => {
        if (!state.currentProject) {
            clearInterval(state.pipelineStatusInterval);
            return;
        }
        try {
            const status = await fetchAuthenticated(`/projects/${state.currentProject.id}/status`);
            updatePipelineStatus(status);
            if (status.status === 'complete' || status.status === 'error') {
                clearInterval(state.pipelineStatusInterval);
                if (status.status === 'complete') {
                    showToast("Extraction terminée!", "success");
                    loadProjects();
                } else {
                    showToast(status.error || "Erreur durant l'extraction", "error");
                }
            }
        } catch (error) {
            console.error('Erreur polling:', error);
            clearInterval(state.pipelineStatusInterval);
        }
    }, 3000);
}

function updatePipelineStatus(status) {
    document.getElementById('statusMessage').textContent = getStatusText(status.status);
    document.getElementById('progressBar').style.width = `${status.progress || 0}%`;
    document.getElementById('statusDetails').textContent = status.step || '...';
}

// --- RÉSULTATS & ANALYSE ---
async function viewProjectResults(projectId) {
    try {
        const data = await fetchAuthenticated(`/projects/${projectId}/data`);
        state.projectData = data;
        renderResultsTable();
        switchSection('analysis');
        showToast("Résultats chargés.", "success");
    } catch (error) {
        console.error("Erreur chargement résultats:", error);
    }
}

function renderResultsTable(dataToRender = state.projectData) {
    const tbody = document.getElementById('referencesTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!dataToRender || dataToRender.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center p-4">Aucune donnée à afficher.</td></tr>`;
        return;
    }
    dataToRender.forEach(item => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${item.pmid || 'N/A'}</td>
            <td>${item.title || 'Titre non disponible'}</td>
            <td>${item.authors || 'Auteurs non disponibles'}</td>
            <td>${item.pdf_path ? 'Oui' : 'Non'}</td>
            <td>-</td>
            <td><button class="btn btn--sm btn--outline">Détails</button></td>`;
        tbody.appendChild(row);
    });
}

function applyTableFilters() {
    const filterText = document.getElementById('filterText').value.toLowerCase();
    const filteredData = state.projectData.filter(item => {
        return (item.title?.toLowerCase() || '').includes(filterText) ||
               (item.authors?.toLowerCase() || '').includes(filterText);
    });
    renderResultsTable(filteredData);
}

async function generateDiscussion() {
    if (!state.currentProject) return showToast("Aucun projet sélectionné.", "error");
    const container = document.getElementById('discussionResult');
    container.innerHTML = 'Génération en cours...';
    try {
        const data = await fetchAuthenticated(`/projects/${state.currentProject.id}/discussion-draft`, { method: 'POST' });
        container.innerHTML = `<p>${data.draft.replace(/\n/g, '</p><p>')}</p>`;
    } catch (error) {
        container.innerHTML = `<p class="text-red-500">Erreur lors de la génération.</p>`;
    }
}

async function generateKnowledgeGraph() {
    if (!state.currentProject) return showToast("Aucun projet sélectionné.", "error");
    const container = document.getElementById('knowledgeGraphContainer');
    container.innerHTML = 'Génération du graphe...';
    try {
        const data = await fetchAuthenticated(`/projects/${state.currentProject.id}/knowledge-graph`);
        if (data.nodes && data.edges.length > 0) {
            renderKnowledgeGraph(data.nodes, data.edges);
        } else {
            container.innerHTML = '<p>Aucune relation significative trouvée.</p>';
        }
    } catch (error) {
        container.innerHTML = `<p class="text-red-500">Erreur lors de la génération du graphe.</p>`;
    }
}

function renderKnowledgeGraph(nodes, edges) {
    const container = document.getElementById('knowledgeGraphContainer');
    container.innerHTML = '';
    const width = container.clientWidth;
    const height = 400;
    const svg = d3.select(container).append("svg").attr("width", width).attr("height", height);

    const simulation = d3.forceSimulation(nodes)
        .force("link", d3.forceLink(edges).id(d => d.id).distance(120))
        .force("charge", d3.forceManyBody().strength(-150))
        .force("center", d3.forceCenter(width / 2, height / 2));

    const link = svg.append("g").attr("stroke", "#999").attr("stroke-opacity", 0.6)
        .selectAll("line").data(edges).join("line").attr("stroke-width", 1.5);

    const node = svg.append("g").attr("stroke", "#fff").attr("stroke-width", 1.5)
        .selectAll("circle").data(nodes).join("circle")
        .attr("r", 8).attr("fill", "#1FB8CD").call(drag(simulation));

    node.append("title").text(d => d.title);

    simulation.on("tick", () => {
        link.attr("x1", d => d.source.x).attr("y1", d => d.source.y)
            .attr("x2", d => d.target.x).attr("y2", d => d.target.y);
        node.attr("cx", d => d.x).attr("cy", d => d.y);
    });

    function drag(simulation) {
        const dragstarted = (event) => { if (!event.active) simulation.alphaTarget(0.3).restart(); event.subject.fx = event.subject.x; event.subject.fy = event.subject.y; };
        const dragged = (event) => { event.subject.fx = event.x; event.subject.fy = event.y; };
        const dragended = (event) => { if (!event.active) simulation.alphaTarget(0); event.subject.fx = null; event.subject.fy = null; };
        return d3.drag().on("start", dragstarted).on("drag", dragged).on("end", dragended);
    }
}

// --- MODÈLES OLLAMA & UTILITAIRES ---
async function loadOllamaModels() {
    const modelSelect = document.getElementById('aiModel');
    try {
        const data = await fetchAuthenticated('/ollama/models');
        modelSelect.innerHTML = '';
        data.models.forEach(model => {
            const option = document.createElement('option');
            option.value = model;
            option.textContent = model;
            if (model === data.recommended) {
                option.selected = true;
                option.textContent += ' (Recommandé)';
            }
            modelSelect.appendChild(option);
        });
    } catch (error) {
        modelSelect.innerHTML = '<option value="llama3:latest">llama3:latest (par défaut)</option>';
    }
}

async function fetchAuthenticated(url, options = {}) {
    const headers = { ...options.headers };
    if (state.token) headers['Authorization'] = `Bearer ${state.token}`;
    if (options.body) headers['Content-Type'] = 'application/json';
    try {
        const response = await fetch('http://localhost:5000' + url, { ...options, headers });
        if (response.status === 401) { logout(); throw new Error("Session expirée"); }
        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ message: response.statusText }));
            throw new Error(errorData.message || `Erreur HTTP ${response.status}`);
        }
        return response.json();
    } catch (error) {
        showToast(error.message, "error");
        throw error;
    }
}

function showToast(message, type = 'info', duration = 4000) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icons = { success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️' };
    toast.innerHTML = `${icons[type] || 'ℹ️'} ${message}`;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), duration);
}

function openModal(id) { document.getElementById(id)?.classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id)?.classList.add('hidden'); }
function getStatusText(status) {
    const map = { 'pending': 'En attente', 'running': 'En cours', 'complete': 'Terminé', 'error': 'Erreur' };
    return map[status] || status;
}
function togglePmidInput() {
    const source = document.getElementById('pmidSource').value;
    ['pmidTextareaContainer', 'zoteroImportContainer', 'fileImportContainer'].forEach(id => document.getElementById(id)?.classList.add('hidden'));
    const containerId = source === 'textarea' ? 'pmidTextareaContainer' : (source === 'zotero' ? 'zoteroImportContainer' : 'fileImportContainer');
    document.getElementById(containerId)?.classList.remove('hidden');
}
function switchSection(sectionName) {
    document.querySelectorAll('.section.active, .sidebar__link.active').forEach(el => el.classList.remove('active'));
    document.getElementById(sectionName)?.classList.add('active');
    document.querySelector(`.sidebar__link[data-section="${sectionName}"]`)?.classList.add('active');
}
