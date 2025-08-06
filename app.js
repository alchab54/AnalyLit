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
        // Auto-login avec les identifiants par défaut
        autoLogin();
    }
    
    setupAuthEventListeners();
}

// --- AUTO-LOGIN POUR SIMPLIFIER ---
async function autoLogin() {
    try {
        const response = await fetch('http://localhost:5000/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'admin', password: 'admin' })
        });
        
        const data = await response.json();
        if (data.token) {
            localStorage.setItem('analylit_token', data.token);
            localStorage.setItem('analylit_username', data.username);
            localStorage.setItem('analylit_userId', data.user_id);
            state.token = data.token;
            state.username = data.username;
            state.userId = data.user_id;
            showApp();
            startApp();
        } else {
            showToast("Échec de la connexion automatique", "error");
            showAuth();
        }
    } catch (error) {
        console.error('Erreur auto-login:', error);
        showToast("Erreur de connexion au serveur", "error");
        showAuth();
    }
}

// --- GESTION DE L'AUTHENTIFICATION ---
function setupAuthEventListeners() {
    const btnLogin = document.getElementById('btnLogin');
    const btnRegister = document.getElementById('btnRegister');
    const btnLogout = document.getElementById('btnLogout');
    const showRegister = document.getElementById('showRegister');
    const showLogin = document.getElementById('showLogin');
    
    if (btnLogin) btnLogin.addEventListener('click', login);
    if (btnRegister) btnRegister.addEventListener('click', register);
    if (btnLogout) btnLogout.addEventListener('click', logout);
    if (showRegister) showRegister.addEventListener('click', () => toggleAuthView(false));
    if (showLogin) showLogin.addEventListener('click', () => toggleAuthView(true));
}

async function login() {
    const username = document.getElementById('loginUsername').value;
    const password = document.getElementById('loginPassword').value;
    
    if (!username || !password) {
        showToast("Veuillez remplir tous les champs", "error");
        return;
    }
    
    try {
        const response = await fetch('http://localhost:5000/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        
        const data = await response.json();
        if (data.token) {
            localStorage.setItem('analylit_token', data.token);
            localStorage.setItem('analylit_username', data.username);
            localStorage.setItem('analylit_userId', data.user_id);
            state.token = data.token;
            state.username = data.username;
            state.userId = data.user_id;
            showApp();
            startApp();
            showToast("Connexion réussie", "success");
        } else {
            showToast(data.message || "Échec de la connexion", "error");
        }
    } catch (error) {
        console.error('Erreur de connexion:', error);
        showToast("Erreur de connexion au serveur", "error");
    }
}

async function register() {
    const username = document.getElementById('registerUsername').value;
    const password = document.getElementById('registerPassword').value;
    
    if (!username || !password) {
        showToast("Veuillez remplir tous les champs", "error");
        return;
    }
    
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
        console.error('Erreur d\'inscription:', error);
        showToast("Erreur de connexion au serveur", "error");
    }
}

function logout() {
    localStorage.removeItem('analylit_token');
    localStorage.removeItem('analylit_username');
    localStorage.removeItem('analylit_userId');
    state.token = null;
    state.username = null;
    state.userId = null;
    if (state.socket) state.socket.disconnect();
    showAuth();
    showToast("Déconnexion réussie", "info");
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
    const loginView = document.getElementById('loginView');
    const registerView = document.getElementById('registerView');
    if (loginView) loginView.classList.toggle('hidden', !isLogin);
    if (registerView) registerView.classList.toggle('hidden', isLogin);
}

// --- DÉMARRAGE DE L'APPLICATION PRINCIPALE ---
function startApp() {
    setupAppEventListeners();
    connectWebSocket();
    loadProjects();
    loadOllamaModels();
    switchSection('projects');
}

// --- GESTION DES ÉVÉNEMENTS DE L'APPLICATION ---
function setupAppEventListeners() {
    // Navigation
    document.querySelectorAll('.sidebar__link').forEach(link => {
        link.addEventListener('click', e => {
            e.preventDefault();
            const section = e.target.dataset.section;
            if (section) switchSection(section);
        });
    });
    
    // Projets
    const btnNewProject = document.getElementById('btnNewProject');
    const projectModalCloseBtn = document.getElementById('projectModalCloseBtn');
    const btnCreateProject = document.getElementById('btnCreateProject');
    const projectList = document.getElementById('projectList');
    
    if (btnNewProject) btnNewProject.addEventListener('click', () => openModal('projectModal'));
    if (projectModalCloseBtn) projectModalCloseBtn.addEventListener('click', () => closeModal('projectModal'));
    if (btnCreateProject) btnCreateProject.addEventListener('click', createProject);
    if (projectList) projectList.addEventListener('click', handleProjectListClick);
    
    // Configuration et Lancement
    const pmidSource = document.getElementById('pmidSource');
    const btnStartExtraction = document.getElementById('btnStartExtraction');
    
    if (pmidSource) pmidSource.addEventListener('change', togglePmidInput);
    if (btnStartExtraction) btnStartExtraction.addEventListener('click', startExtraction);
    
    // Résultats et Filtres
    const filterText = document.getElementById('filterText');
    const filterYear = document.getElementById('filterYear');
    const filterJournal = document.getElementById('filterJournal');
    
    if (filterText) filterText.addEventListener('input', applyTableFilters);
    if (filterYear) filterYear.addEventListener('input', applyTableFilters);
    if (filterJournal) filterJournal.addEventListener('input', applyTableFilters);
    
    // Analyse Approfondie
    const btnGenerateDiscussion = document.getElementById('btnGenerateDiscussion');
    const btnGenerateGraph = document.getElementById('btnGenerateGraph');
    
    if (btnGenerateDiscussion) btnGenerateDiscussion.addEventListener('click', generateDiscussion);
    if (btnGenerateGraph) btnGenerateGraph.addEventListener('click', generateKnowledgeGraph);
}

// --- COMMUNICATION TEMPS RÉEL (WEBSOCKETS) ---
function connectWebSocket() {
    try {
        state.socket = io('http://localhost:5000', {
            transports: ['polling', 'websocket']
        });
        
        state.socket.on('connect', () => {
            console.log('Connecté au serveur WebSocket.');
            showToast("Connexion temps réel établie", "success");
        });
        
        state.socket.on('connect_error', (error) => {
            console.error('Erreur WebSocket:', error);
            showToast("Erreur de connexion temps réel", "warning");
        });
        
        state.socket.on('disconnect', () => {
            console.log('Déconnecté du serveur WebSocket.');
        });
    } catch (error) {
        console.error('Erreur initialisation WebSocket:', error);
    }
}

function joinProjectRoom(projectId) {
    if (state.socket && state.socket.connected) {
        state.socket.emit('join_project', { 
            username: state.username, 
            project_id: projectId 
        });
    }
}

// --- GESTION DES PROJETS ---
async function loadProjects() {
    try {
        const response = await fetchAuthenticated('/projects');
        if (!response) return;
        
        const projects = await response.json();
        const projectList = document.getElementById('projectList');
        
        if (!projectList) return;
        
        projectList.innerHTML = '';
        
        if (projects.length === 0) {
            projectList.innerHTML = `
                <tr>
                    <td colspan="5" style="text-align: center; padding: 20px;">
                        Aucun projet trouvé. Créez votre premier projet !
                    </td>
                </tr>
            `;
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
                    <button class="btn btn--sm btn--outline" data-action="select" data-project-id="${project.id}">
                        Sélectionner
                    </button>
                    ${project.status === 'complete' ? 
                        `<button class="btn btn--sm btn--primary" data-action="view-results" data-project-id="${project.id}">Résultats</button>` 
                        : ''
                    }
                </td>
            `;
            projectList.appendChild(row);
        });
    } catch (error) {
        console.error('Erreur de chargement des projets:', error);
        showToast("Erreur lors du chargement des projets", "error");
    }
}

function getStatusText(status) {
    const statusMap = {
        'pending': 'En attente',
        'running': 'En cours',
        'complete': 'Terminé',
        'error': 'Erreur'
    };
    return statusMap[status] || status;
}

async function createProject() {
    const projectName = document.getElementById('projectName').value.trim();
    
    if (!projectName) {
        showToast("Veuillez entrer un nom de projet", "error");
        return;
    }
    
    try {
        const response = await fetchAuthenticated('/projects', {
            method: 'POST',
            body: JSON.stringify({ name: projectName })
        });
        
        if (!response) return;
        
        const data = await response.json();
        if (data.status === 'success') {
            closeModal('projectModal');
            document.getElementById('projectName').value = '';
            loadProjects();
            showToast("Projet créé avec succès", "success");
        } else {
            showToast(data.message || "Erreur lors de la création", "error");
        }
    } catch (error) {
        console.error('Erreur création projet:', error);
        showToast("Erreur lors de la création du projet", "error");
    }
}

function handleProjectListClick(event) {
    const action = event.target.dataset.action;
    const projectId = event.target.dataset.projectId;
    
    if (!action || !projectId) return;
    
    switch (action) {
        case 'select':
            selectProject(projectId);
            break;
        case 'view-results':
            viewProjectResults(projectId);
            break;
    }
}

async function selectProject(projectId) {
    try {
        const response = await fetchAuthenticated(`/projects/${projectId}`);
        if (!response) return;
        
        const project = await response.json();
        state.currentProject = project;
        
        document.getElementById('currentProjectHeader').textContent = `Projet: ${project.name}`;
        
        // Afficher la configuration
        document.getElementById('extractionConfigContainer').classList.remove('hidden');
        document.getElementById('noProjectSelectedMessage').classList.add('hidden');
        
        joinProjectRoom(projectId);
        showToast(`Projet "${project.name}" sélectionné`, "success");
        
        switchSection('ai-extraction');
    } catch (error) {
        console.error('Erreur sélection projet:', error);
        showToast("Erreur lors de la sélection du projet", "error");
    }
}

async function viewProjectResults(projectId) {
    try {
        const response = await fetchAuthenticated(`/projects/${projectId}/data`);
        if (!response) return;
        
        const data = await response.json();
        state.projectData = data;
        
        renderResultsTable();
        switchSection('analysis');
        showToast("Résultats chargés", "success");
    } catch (error) {
        console.error('Erreur chargement résultats:', error);
        showToast("Erreur lors du chargement des résultats", "error");
    }
}

// --- GESTION DES MODÈLES OLLAMA ---
async function loadOllamaModels() {
    try {
        const response = await fetchAuthenticated('/ollama/models');
        if (!response) return;
        
        const data = await response.json();
        const modelSelect = document.getElementById('aiModel');
        
        if (!modelSelect) return;
        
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
        console.error('Erreur chargement modèles:', error);
        const modelSelect = document.getElementById('aiModel');
        if (modelSelect) {
            modelSelect.innerHTML = '<option value="llama3:latest">llama3:latest (par défaut)</option>';
        }
    }
}

// --- GESTION DE L'EXTRACTION ---
function togglePmidInput() {
    const source = document.getElementById('pmidSource').value;
    const containers = {
        'textarea': document.getElementById('pmidTextareaContainer'),
        'zotero': document.getElementById('zoteroImportContainer'),
        'import_file': document.getElementById('fileImportContainer')
    };
    
    Object.values(containers).forEach(container => {
        if (container) container.classList.add('hidden');
    });
    
    if (containers[source]) {
        containers[source].classList.remove('hidden');
    }
}

async function startExtraction() {
    if (!state.currentProject) {
        showToast("Veuillez sélectionner un projet", "error");
        return;
    }
    
    const source = document.getElementById('pmidSource').value;
    let pmids = [];
    
    if (source === 'textarea') {
        const textarea = document.getElementById('pmidTextarea');
        pmids = textarea.value.split('\n')
            .map(line => line.trim())
            .filter(line => line && /^\d+$/.test(line));
    }
    
    if (pmids.length === 0) {
        showToast("Veuillez fournir des PMIDs valides", "error");
        return;
    }
    
    const model = document.getElementById('aiModel').value;
    
    try {
        const response = await fetchAuthenticated(`/projects/${state.currentProject.id}/run`, {
            method: 'POST',
            body: JSON.stringify({ pmids, model })
        });
        
        if (!response) return;
        
        const data = await response.json();
        if (data.status === 'started') {
            showToast("Extraction démarrée", "success");
            startStatusPolling();
        } else {
            showToast("Erreur lors du démarrage", "error");
        }
    } catch (error) {
        console.error('Erreur démarrage extraction:', error);
        showToast("Erreur lors du démarrage de l'extraction", "error");
    }
}

function startStatusPolling() {
    if (state.pipelineStatusInterval) {
        clearInterval(state.pipelineStatusInterval);
    }
    
    state.pipelineStatusInterval = setInterval(async () => {
        try {
            const response = await fetchAuthenticated(`/projects/${state.currentProject.id}/status`);
            if (!response) return;
            
            const status = await response.json();
            updatePipelineStatus(status);
            
            if (status.status === 'complete' || status.status === 'error') {
                clearInterval(state.pipelineStatusInterval);
                state.pipelineStatusInterval = null;
                
                if (status.status === 'complete') {
                    showToast("Extraction terminée avec succès", "success");
                    loadProjects(); // Recharger la liste des projets
                } else {
                    showToast("Erreur lors de l'extraction", "error");
                }
            }
        } catch (error) {
            console.error('Erreur polling status:', error);
        }
    }, 2000);
}

function updatePipelineStatus(status) {
    const statusMessage = document.getElementById('statusMessage');
    const progressBar = document.getElementById('progressBar');
    const statusDetails = document.getElementById('statusDetails');
    
    if (statusMessage) statusMessage.textContent = getStatusText(status.status);
    if (progressBar) progressBar.style.width = `${status.progress}%`;
    if (statusDetails) statusDetails.textContent = status.step || 'En cours...';
    
    if (status.error) {
        if (statusDetails) statusDetails.textContent = `Erreur: ${status.error}`;
        if (statusMessage) statusMessage.textContent = 'Erreur';
    }
}

// --- GESTION DE LA NAVIGATION ---
function switchSection(sectionName) {
    // Masquer toutes les sections
    document.querySelectorAll('.section').forEach(section => {
        section.classList.remove('active');
    });
    
    // Désactiver tous les liens de navigation
    document.querySelectorAll('.sidebar__link').forEach(link => {
        link.classList.remove('active');
    });
    
    // Afficher la section demandée
    const targetSection = document.getElementById(sectionName);
    if (targetSection) {
        targetSection.classList.add('active');
    }
    
    // Activer le lien de navigation correspondant
    const targetLink = document.querySelector(`.sidebar__link[data-section="${sectionName}"]`);
    if (targetLink) {
        targetLink.classList.add('active');
    }
    
    // Logique spécifique par section
    switch (sectionName) {
        case 'analysis':
            if (state.projectData.length > 0) {
                document.getElementById('analysisResultsContainer').classList.remove('hidden');
                document.getElementById('noResultsDataMessage').classList.add('hidden');
                renderResultsTable();
            } else {
                document.getElementById('analysisResultsContainer').classList.add('hidden');
                document.getElementById('noResultsDataMessage').classList.remove('hidden');
            }
            break;
            
        case 'visualizations':
            if (state.projectData.length > 0) {
                document.getElementById('visualizationsContainer').classList.remove('hidden');
                document.getElementById('noVisualsMessage').classList.add('hidden');
            } else {
                document.getElementById('visualizationsContainer').classList.add('hidden');
                document.getElementById('noVisualsMessage').classList.remove('hidden');
            }
            break;
            
        case 'synthesis':
            if (state.currentProject && state.currentProject.status === 'complete') {
                document.getElementById('synthesisContainer').classList.remove('hidden');
                document.getElementById('noProjectForSynthesisMessage').classList.add('hidden');
            } else {
                document.getElementById('synthesisContainer').classList.add('hidden');
                document.getElementById('noProjectForSynthesisMessage').classList.remove('hidden');
            }
            break;
    }
}

// --- RENDU DES RÉSULTATS ---
function renderResultsTable() {
    const tbody = document.getElementById('referencesTableBody');
    if (!tbody || !state.projectData) return;
    
    tbody.innerHTML = '';
    
    state.projectData.forEach(item => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${item.pmid || 'N/A'}</td>
            <td>${item.title || 'Titre non disponible'}</td>
            <td>${item.authors || 'Auteurs non disponibles'}</td>
            <td>Non disponible</td>
            <td>-</td>
            <td>
                <button class="btn btn--sm btn--outline" onclick="viewItemDetails('${item.pmid}')">
                    Voir
                </button>
            </td>
        `;
        tbody.appendChild(row);
    });
}

function applyTableFilters() {
    const filterText = document.getElementById('filterText')?.value.toLowerCase() || '';
    const filterYear = document.getElementById('filterYear')?.value || '';
    const filterJournal = document.getElementById('filterJournal')?.value.toLowerCase() || '';
    
    const rows = document.querySelectorAll('#referencesTableBody tr');
    
    rows.forEach(row => {
        const title = row.cells[1]?.textContent.toLowerCase() || '';
        const authors = row.cells[2]?.textContent.toLowerCase() || '';
        
        const matchesText = !filterText || title.includes(filterText) || authors.includes(filterText);
        const matchesYear = !filterYear || row.textContent.includes(filterYear);
        const matchesJournal = !filterJournal || row.textContent.toLowerCase().includes(filterJournal);
        
        row.style.display = (matchesText && matchesYear && matchesJournal) ? '' : 'none';
    });
}

function viewItemDetails(pmid) {
    const item = state.projectData.find(d => d.pmid === pmid);
    if (!item) return;
    
    alert(`Détails pour PMID ${pmid}:\n\nTitre: ${item.title}\nAuteurs: ${item.authors}\nConclusions: ${item.conclusions || 'Non disponible'}`);
}

// --- ANALYSE APPROFONDIE ---
async function generateDiscussion() {
    if (!state.currentProject) {
        showToast("Aucun projet sélectionné", "error");
        return;
    }
    
    const container = document.getElementById('discussionResult');
    if (!container) return;
    
    container.innerHTML = '<p>Génération en cours...</p>';
    
    try {
        const response = await fetchAuthenticated(`/projects/${state.currentProject.id}/discussion-draft`, {
            method: 'POST'
        });
        
        if (!response) return;
        
        const data = await response.json();
        if (data.error) throw new Error(data.error);
        
        container.innerHTML = `<p>${data.draft.replace(/\n/g, '</p><p>')}</p>`;
        showToast("Discussion générée", "success");
    } catch (error) {
        console.error('Erreur génération discussion:', error);
        container.innerHTML = `<p>Erreur: ${error.message}</p>`;
        showToast("Erreur lors de la génération", "error");
    }
}

async function generateKnowledgeGraph() {
    if (!state.currentProject) {
        showToast("Aucun projet sélectionné", "error");
        return;
    }
    
    const container = document.getElementById('knowledgeGraphContainer');
    if (!container) return;
    
    container.innerHTML = '<p>Génération du graphe...</p>';
    
    try {
        const response = await fetchAuthenticated(`/projects/${state.currentProject.id}/knowledge-graph`);
        if (!response) return;
        
        const data = await response.json();
        if (data.error) throw new Error(data.error);
        
        if (data.nodes && data.edges) {
            renderKnowledgeGraph(data.nodes, data.edges);
            showToast("Graphe généré", "success");
        } else {
            container.innerHTML = '<p>Aucune relation trouvée</p>';
        }
    } catch (error) {
        console.error('Erreur génération graphe:', error);
        container.innerHTML = `<p>Erreur: ${error.message}</p>`;
        showToast("Erreur lors de la génération", "error");
    }
}

function renderKnowledgeGraph(nodes, edges) {
    const container = document.getElementById('knowledgeGraphContainer');
    if (!container) return;
    
    // Simulation simple d'un graphe
    container.innerHTML = `
        <div style="border: 1px solid #ddd; padding: 20px; border-radius: 8px;">
            <h4>Graphe de Connaissances</h4>
            <p><strong>Nœuds:</strong> ${nodes.length} articles</p>
            <p><strong>Relations:</strong> ${edges.length} connexions</p>
            <ul>
                ${edges.map(edge => `
                    <li>${edge.source} ↔ ${edge.target}: ${edge.type}</li>
                `).join('')}
            </ul>
        </div>
    `;
}

// --- UTILITAIRES ---
async function fetchAuthenticated(url, options = {}) {
    const headers = {
        ...options.headers,
        'Authorization': `Bearer ${state.token}`
    };
    
    if (!(options.body instanceof FormData) && options.body) {
        headers['Content-Type'] = 'application/json';
    }
    
    try {
        const response = await fetch('http://localhost:5000' + url, {
            ...options,
            headers
        });
        
        if (response.status === 401) {
            logout();
            return null;
        }
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        return response;
    } catch (error) {
        console.error('Fetch error:', error);
        showToast(`Erreur réseau: ${error.message}`, "error");
        return null;
    }
}

function showToast(message, type = 'info', duration = 5000) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    const icons = {
        success: '✅',
        error: '❌',
        info: 'ℹ️',
        warning: '⚠️'
    };
    
    toast.innerHTML = `${icons[type] || 'ℹ️'} ${message}`;
    container.appendChild(toast);
    
    setTimeout(() => {
        if (toast.parentNode) {
            toast.parentNode.removeChild(toast);
        }
    }, duration);
}

function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
        modal.classList.remove('hidden');
    }
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
        modal.classList.add('hidden');
    }
}