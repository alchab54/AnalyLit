# --- Étape 1: Image de base ---
FROM python:3.9-slim

# --- Étape 2: Configuration de l'environnement ---
WORKDIR /app

# Installe les dépendances système nécessaires pour PyMuPDF
RUN apt-get update && apt-get install -y libmupdf-dev && rm -rf /var/lib/apt/lists/*

# --- Étape 3: Installation des dépendances Python ---
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# --- Étape 4: Copie des fichiers de l'application ---
COPY . .

# --- Étape 5: Exposition du port ---
EXPOSE 5000

# --- Étape 6: Commande de lancement (CORRIGÉE ET FINALE) ---
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "server:app"]


# avec Flask-SocketIO et la gestion correcte des requêtes CORS.
CMD ["gunicorn", "--worker-class", "eventlet", "-w", "1", "--bind", "0.0.0.0:5000", "server:app"]
