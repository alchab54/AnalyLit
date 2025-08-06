#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
Benchmark de Performance pour Ollama.
Ce script mesure les performances de l'extracteur asynchrone en utilisant
uniquement Ollama, et fournit des projections de temps pour différentes
tailles de corpus.
"""

import asyncio
import time
import pandas as pd
from pathlib import Path
from typing import List, Dict

class OllamaBenchmark:
    """Classe pour le benchmarking spécialisé d'Ollama."""
    
    async def run_benchmark(self, pmids: List[str]) -> Dict:
        """Exécute un test de performance sur un échantillon de PMIDs."""
        try:
            from async_extractor_ollama_only import AsyncExtractionOrchestrator, AdvancedOllamaOnlyConfig
        except ImportError:
            print("ERREUR: Le script 'async_extractor_ollama_only.py' est nécessaire pour ce benchmark.")
            return {}

        config = AdvancedOllamaOnlyConfig(max_concurrent_requests=10, max_requests_per_minute=35)
        
        # Utilise un échantillon de 15 PMIDs pour un test rapide
        sample_pmids = pmids[:15] if len(pmids) >= 15 else pmids
        benchmark_file = Path("benchmark_results_temp.csv")
        
        start_time = time.time()
        orchestrator = AsyncExtractionOrchestrator(config)
        await orchestrator.run(sample_pmids, benchmark_file)
        total_time = time.time() - start_time
        
        # Analyse des résultats
        success_rate = 0.0
        if benchmark_file.exists():
            try:
                df = pd.read_csv(benchmark_file)
                success_count = len(df[df['extraction_status'] == 'success'])
                success_rate = success_count / len(df) if len(df) > 0 else 0
                benchmark_file.unlink() # Nettoyage
            except Exception as e:
                print(f"Avertissement: Impossible d'analyser le fichier de résultats du benchmark: {e}")

        return {
            'total_time': total_time,
            'throughput': len(sample_pmids) / total_time if total_time > 0 else 0,
            'success_rate': success_rate,
            'pmids_processed': len(sample_pmids)
        }
    
    def generate_report(self, results: Dict):
        """Affiche un rapport de performance détaillé."""
        if not results: return

        print("\n" + "="*70)
        print("📊 RAPPORT DE PERFORMANCE - OLLAMA EXCLUSIF")
        print("="*70)
        
        print(f"\n⚙️  Résultats du Benchmark :")
        print(f"  - PMIDs traités    : {results['pmids_processed']}")
        print(f"  - Temps total      : {results['total_time']:.2f} secondes")
        print(f"  - Débit            : {results['throughput']:.2f} PMIDs/seconde")
        print(f"  - Taux de succès   : {results['success_rate']:.1%}")
        
        print(f"\n⏱️  Projections de Temps d'Extraction :")
        for size in [50, 100, 328, 1000]:
            time_estimate_min = (size / results['throughput']) / 60 if results['throughput'] > 0 else float('inf')
            print(f"  - {size:>4d} PMIDs : ~{time_estimate_min:.1f} minutes")
        
        print("\n" + "="*70)

async def main():
    pmids_file = Path("pmid_list.txt")
    if not pmids_file.exists():
        print(f"❌ Fichier '{pmids_file}' introuvable. Le benchmark ne peut pas s'exécuter.")
        return
    
    with open(pmids_file, 'r') as f:
        pmids = [line.strip() for line in f if line.strip().isdigit()]
    
    if len(pmids) < 5:
        print("❌ Pas assez de PMIDs dans le fichier pour un test significatif (minimum 5).")
        return
    
    benchmark = OllamaBenchmark()
    results = await benchmark.run_benchmark(pmids)
    benchmark.generate_report(results)

if __name__ == "__main__":
    asyncio.run(main())
