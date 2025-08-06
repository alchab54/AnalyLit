#!/usr/bin/env python3
# -*- coding: utf-8 -*-

import sys
import subprocess
import uuid
import json
import sqlite3
import os
import jwt
import datetime
from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from concurrent.futures import ThreadPoolExecutor
from functools import wraps
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
from flask_socketio import SocketIO, join_room
import pandas as pd
import requests

# --- Import des modules d'analyse ---
try:
    from select_ollama_model import fetch_models, select_best_model
    from advanced_analysis import generate_discussion_draft, generate_knowledge_graph_data
    import rispy
    import bibtexparser
except ImportError as e:
    print(f"AVERTISSEMENT: Un module optionnel est manquant: {e}")
    def fetch_models(): return ["llama3:latest"]
    def select_best_model(models): return models[0] if models else None

# --- CONFIGURATION ---
app = Flask(__name__)
CORS(app, origins=["http://localhost:8080"], supports_credentials=True)
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'une_cle_secrete_tres_solide')
socketio = SocketIO(app, cors_allowed_origins=["http://localhost:8080"])

executor = ThreadPoolExecutor(max_workers=2)
PROJECTS_DIR = Path("projects")
DATABASE_FILE = PROJECTS_DIR / "database.db"

def init_db():
    with sqlite3.connect(DATABASE_FILE) as conn:
        c = conn.cursor()
        c.execute("PRAGMA foreign_keys = ON;")
        c.execute("""CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL)""")
        c.execute("""CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id INTEGER NOT NULL, created_at TEXT NOT NULL, status TEXT DEFAULT 'pending', result_file TEXT, report_image TEXT, FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE)""")
        c.execute("""CREATE TABLE IF NOT EXISTS project_members (project_id TEXT NOT NULL, user_id INTEGER NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(project_id, user_id))""")
        c.execute("""CREATE TABLE IF NOT EXISTS annotations (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, pmid TEXT, user_id INTEGER, author_name TEXT, tags TEXT, notes TEXT, FOREIGN KEY(user_id) REFERENCES users(id), UNIQUE(project_id, pmid))""")
        c.execute("""CREATE TABLE IF NOT EXISTS review_votes (project_id TEXT, pmid TEXT, user_id INTEGER, vote TEXT, FOREIGN KEY(user_id) REFERENCES users(id), PRIMARY KEY(project_id, pmid, user_id))""")
        try:
            default_hash = generate_password_hash("admin", method='pbkdf2:sha256')
            c.execute("INSERT INTO users (username, password_hash) VALUES (?, ?)", ("admin", default_hash))
        except sqlite3.IntegrityError:
            pass
        conn.commit()

# --- DÉCORATEURS ---
def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = None
        auth_header = request.headers.get('Authorization')
        if auth_header and auth_header.startswith('Bearer '):
            token = auth_header.split(' ')[1]
        if not token: return jsonify({'message': 'Token manquant!'}), 401
        try:
            data = jwt.decode(token, app.config['SECRET_KEY'], algorithms=["HS256"])
            with sqlite3.connect(DATABASE_FILE) as conn:
                conn.row_factory = sqlite3.Row
                current_user = conn.cursor().execute("SELECT * FROM users WHERE id = ?", (data['user_id'],)).fetchone()
            if not current_user: return jsonify({'message': 'Utilisateur non trouvé'}), 401
            return f(dict(current_user), *args, **kwargs)
        except Exception: return jsonify({'message': 'Token invalide'}), 401
    return decorated

# --- TÂCHE PIPELINE ---
def run_pipeline_task(project_id, pmids_content, model):
    project_dir = PROJECTS_DIR / project_id
    project_dir.mkdir(exist_ok=True)
    def update_status_in_db(status, result_file=None, report_image=None):
        with sqlite3.connect(DATABASE_FILE) as conn:
            conn.cursor().execute("UPDATE projects SET status=?, result_file=?, report_image=? WHERE id=?", (status, result_file, report_image, project_id))
            conn.commit()
    try:
        socketio.emit('pipeline_update', {'project_id': project_id, 'status': 'running', 'progress': 10, 'step': 'Préparation...'})
        pmid_file = project_dir / "pmid_list.txt"
        pmid_file.write_text(pmids_content)
        output_file = project_dir / "final_optimized_results.csv"
        cmd = [sys.executable, 'main_launcher.py', 'run_full_pipeline', '--pmids-file', str(pmid_file), '--model', model, '--output-file', str(output_file)]
        process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8')
        progress_map = {"VÉRIFICATION": 20, "LANCEMENT DE L'EXTRACTION": 30, "Extraction terminée": 60, "LANCEMENT DE L'OPTIMISATION": 70, "Optimisation terminée": 90, "Pipeline complet terminé": 100}
        for line in iter(process.stdout.readline, ''):
            print(f"[Pipeline {project_id}]: {line.strip()}")
            for key, progress in progress_map.items():
                if key in line:
                    socketio.emit('pipeline_update', {'project_id': project_id, 'status': 'running', 'progress': progress, 'step': line.strip()})
        process.wait()
        if process.returncode == 0:
            report_image_path = project_dir / "prisma_output/prisma_flow_diagram_advanced.png"
            report_image_rel_path = str(report_image_path.relative_to(PROJECTS_DIR)) if report_image_path.exists() else None
            output_file_rel_path = str(output_file.relative_to(PROJECTS_DIR))
            update_status_in_db('complete', output_file_rel_path, report_image_rel_path)
            socketio.emit('pipeline_completed', {'project_id': project_id, 'status': 'complete'})
        else:
            error_output = process.stderr.read()
            update_status_in_db('error')
            socketio.emit('pipeline_update', {'project_id': project_id, 'status': 'error', 'error': error_output})
    except Exception as e:
        update_status_in_db('error')
        socketio.emit('pipeline_update', {'project_id': project_id, 'status': 'error', 'error': str(e)})

# --- ENDPOINTS ---
@app.route('/login', methods=['POST', 'OPTIONS'])
def login():
    if request.method == 'OPTIONS': return jsonify({})
    auth = request.get_json()
    if not auth or not auth.get('username') or not auth.get('password'): return jsonify({'message': 'Données manquantes'}), 400
    with sqlite3.connect(DATABASE_FILE) as conn:
        conn.row_factory = sqlite3.Row
        user = conn.cursor().execute("SELECT * FROM users WHERE username = ?", (auth['username'],)).fetchone()
        if not user or not check_password_hash(user['password_hash'], auth['password']): return jsonify({'message': 'Identifiants incorrects'}), 401
        token = jwt.encode({'user_id': user['id'], 'exp': datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=24)}, app.config['SECRET_KEY'], algorithm="HS256")
        return jsonify({'token': token, 'username': user['username'], 'user_id': user['id']})

@app.route('/projects', methods=['GET', 'POST', 'OPTIONS'])
@token_required
def projects_route(current_user):
    if request.method == 'OPTIONS': return jsonify({})
    if request.method == 'GET':
        with sqlite3.connect(DATABASE_FILE) as conn:
            conn.row_factory = sqlite3.Row
            projects = conn.cursor().execute("SELECT p.*, u.username as owner_name FROM projects p JOIN project_members pm ON p.id = pm.project_id JOIN users u ON p.owner_id = u.id WHERE pm.user_id = ? ORDER BY p.created_at DESC", (current_user['id'],)).fetchall()
            return jsonify([dict(p) for p in projects])
    data = request.get_json()
    if not data or not data.get('name'): return jsonify({'message': 'Nom du projet requis'}), 400
    project_id = str(uuid.uuid4())
    with sqlite3.connect(DATABASE_FILE) as conn:
        c = conn.cursor()
        c.execute("INSERT INTO projects (id, name, owner_id, created_at, status) VALUES (?, ?, ?, datetime('now'), ?)", (project_id, data['name'], current_user['id'], 'pending'))
        c.execute("INSERT INTO project_members (project_id, user_id) VALUES (?, ?)", (project_id, current_user['id']))
        conn.commit()
    return jsonify({"id": project_id, "name": data['name']}), 201

@app.route('/projects/<project_id>', methods=['GET', 'OPTIONS'])
@token_required
def get_project(current_user, project_id):
    if request.method == 'OPTIONS': return jsonify({})
    with sqlite3.connect(DATABASE_FILE) as conn:
        conn.row_factory = sqlite3.Row
        member = conn.cursor().execute("SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?", (project_id, current_user['id'])).fetchone()
        if not member: return jsonify({'message': 'Accès non autorisé'}), 403
        project = conn.cursor().execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not project: return jsonify({'message': 'Projet non trouvé'}), 404
        return jsonify(dict(project))

@app.route('/projects/<project_id>/run', methods=['POST', 'OPTIONS'])
@token_required
def run_project_pipeline(current_user, project_id):
    if request.method == 'OPTIONS': return jsonify({})
    data = request.get_json()
    pmids = data.get('pmids', [])
    model = data.get('model', 'llama3')
    if not pmids: return jsonify({'message': 'Aucun PMID fourni'}), 400
    executor.submit(run_pipeline_task, project_id, '\n'.join(pmids), model)
    return jsonify({"status": "started"})

@app.route('/projects/<project_id>/data', methods=['GET', 'OPTIONS'])
@token_required
def get_project_data(current_user, project_id):
    if request.method == 'OPTIONS': return jsonify({})
    with sqlite3.connect(DATABASE_FILE) as conn:
        project = conn.cursor().execute("SELECT result_file FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not project or not project[0]: return jsonify([]), 404
        result_file = PROJECTS_DIR / project[0]
        if not result_file.exists(): return jsonify([]), 404
        df = pd.read_csv(result_file)
        return jsonify(df.to_dict('records'))

@app.route('/projects/<project_id>/discussion-draft', methods=['POST', 'OPTIONS'])
@token_required
def get_discussion_draft(current_user, project_id):
    if request.method == 'OPTIONS': return jsonify({})
    with sqlite3.connect(DATABASE_FILE) as conn:
        project = conn.cursor().execute("SELECT result_file FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not project or not project[0]: return jsonify({'error': 'Fichier de résultats non trouvé'}), 404
        result_file = PROJECTS_DIR / project[0]
        if not result_file.exists(): return jsonify({'error': 'Fichier de résultats non trouvé'}), 404
        df = pd.read_csv(result_file)
        draft = generate_discussion_draft(df)
        return jsonify({'draft': draft})

@app.route('/projects/<project_id>/knowledge-graph', methods=['GET', 'OPTIONS'])
@token_required
def get_knowledge_graph(current_user, project_id):
    if request.method == 'OPTIONS': return jsonify({})
    with sqlite3.connect(DATABASE_FILE) as conn:
        project = conn.cursor().execute("SELECT result_file FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not project or not project[0]: return jsonify({'error': 'Fichier de résultats non trouvé'}), 404
        result_file = PROJECTS_DIR / project[0]
        if not result_file.exists(): return jsonify({'error': 'Fichier de résultats non trouvé'}), 404
        df = pd.read_csv(result_file)
        graph_data = generate_knowledge_graph_data(df)
        return jsonify(graph_data)

@app.route('/ollama/models', methods=['GET', 'OPTIONS'])
@token_required
def get_ollama_models(current_user):
    if request.method == 'OPTIONS': return jsonify({})
    try:
        response = requests.get('http://ollama:11434/api/tags', timeout=5)
        response.raise_for_status()
        models = [m.get("name") for m in response.json().get("models", [])]
        recommended = select_best_model(models)
        return jsonify({'models': models, 'recommended': recommended})
    except requests.RequestException:
        return jsonify({'models': ['llama3:latest'], 'recommended': 'llama3:latest', 'error': 'Ollama non accessible'}), 503

# --- DÉMARRAGE ---
if __name__ == '__main__':
    init_db()
    print("🌍 Serveur AnalyLit démarré sur http://localhost:5000")
    socketio.run(app, host='0.0.0.0', port=5000, debug=True, use_reloader=False)
