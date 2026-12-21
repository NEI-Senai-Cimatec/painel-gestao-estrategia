"""Gera o senha_hash para a aba Usuarios.  Uso: python tools/gerar_hash.py usuario senha"""
import hashlib, sys
if len(sys.argv) != 3:
    sys.exit(__doc__)
print(hashlib.sha256(f"{sys.argv[1].strip()}:{sys.argv[2]}".encode("utf-8")).hexdigest())
