# Actualizar adn-agent en una sucursal (remoto, ~5 min)

El `config.json` NO cambia (misma `api_key` y `signing_secret`). Solo se reemplaza el .exe.

1. En el Mac: `cd agent && GOOS=windows GOARCH=amd64 go build -o deploy/bin/adn-agent.exe .`
2. En la máquina de la sucursal (por escritorio remoto), PowerShell como administrador.
   Ajusta el nombre de la tarea si el tuyo es otro (`schtasks /query | findstr /i adn`):
   ```
   schtasks /end /tn "adn-agent"
   ren C:\adn-agent\bin\adn-agent.exe adn-agent.exe.bak
   ```
3. Copia el `adn-agent.exe` nuevo a `C:\adn-agent\bin\` (pegar por el escritorio remoto o `scp`).
4. `schtasks /run /tn "adn-agent"`
5. Comprueba: abre `https://servidor-<sucursal>.tail1e64f4.ts.net/health` → `"status":"ok","db_ok":true` y `"writes_armed":false`.
   (Si el campo `writes_armed` aparece, ya corre la versión nueva.)

Volver atrás: `schtasks /end`, borra el .exe, `ren adn-agent.exe.bak adn-agent.exe`, `schtasks /run`.

Después de esto las escrituras se abren y cierran desde el Mac, sin tocar la máquina:
`npx tsx --env-file=.env.local scripts/adn-names.ts arm <sucursal> 15` (0 la cierra).
El registro de lo escrito queda en `C:\adn-agent\write.log`.
