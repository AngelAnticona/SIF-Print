using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace SifPrintLauncher
{
    static class Program
    {
        private const string MutexName = @"Local\SIF-Print-Launcher-Mutex";
        private const string ShutdownEventName = @"Local\SIF-Print-Shutdown-Event";

        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            string dataDir = ResolverCarpetaDatos(appDir);

            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    // Ya hay una instancia corriendo: abrir la ventana apuntando al puerto activo.
                    int activePort = LeerPuertoActivo(dataDir);
                    AbrirNavegador(appDir, dataDir, activePort, false);
                    return;
                }

                try
                {
                    using (LauncherContext ctx = new LauncherContext(appDir, dataDir))
                    {
                        if (ctx.Iniciar())
                        {
                            Application.Run(ctx);
                        }
                    }
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "No se pudo iniciar SIF-Print.\n\nDetalle: " + ex.Message,
                        "SIF-Print",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                }
            }
        }

        internal static string ResolverCarpetaDatos(string appDir)
        {
            if (File.Exists(Path.Combine(appDir, "modo-portable.txt")))
            {
                return Path.Combine(appDir, "datos-locales");
            }
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(localAppData, "SIF-Print");
        }

        internal static int LeerPuertoActivo(string dataDir)
        {
            string portFile = Path.Combine(dataDir, "puerto.txt");
            for (int i = 0; i < 40; i++)
            {
                if (File.Exists(portFile))
                {
                    int p;
                    if (int.TryParse(File.ReadAllText(portFile).Trim(), out p) && p > 0)
                    {
                        return p;
                    }
                }
                Thread.Sleep(200);
            }
            return 4321;
        }

        internal static string BuscarNavegadorApp()
        {
            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"BraveSoftware\Brave-Browser\Application\brave.exe")
            };

            foreach (string path in candidates)
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path))
                {
                    return path;
                }
            }
            return null;
        }

        internal static Process AbrirNavegador(string appDir, string dataDir, int port, bool trackExit)
        {
            string url = "http://127.0.0.1:" + port + "/";
            string browserPath = BuscarNavegadorApp();
            string profileDir = Path.Combine(dataDir, "navegador");
            Directory.CreateDirectory(profileDir);

            if (!string.IsNullOrEmpty(browserPath))
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = browserPath;
                psi.Arguments = string.Format(
                    "--app=\"{0}\" --user-data-dir=\"{1}\" --no-first-run --no-default-browser-check --disable-background-mode",
                    url,
                    profileDir
                );
                psi.UseShellExecute = false;
                return Process.Start(psi);
            }

            ProcessStartInfo fallback = new ProcessStartInfo(url);
            fallback.UseShellExecute = true;
            return Process.Start(fallback);
        }
    }

    sealed class LauncherContext : ApplicationContext
    {
        private readonly string _appDir;
        private readonly string _dataDir;
        private readonly string _nodeExe;
        private readonly string _entryScript;
        private readonly string _initScript;
        private readonly string _backupScript;
        private readonly string _logFile;
        private readonly string _portFile;

        private NotifyIcon _trayIcon;
        private Control _uiControl;
        private Process _nodeProcess;
        private EventWaitHandle _shutdownEvent;
        private Thread _shutdownListener;
        private StreamWriter _logWriter;
        private readonly object _logLock = new object();
        private int _port = 4321;
        private volatile bool _exiting = false;

        public LauncherContext(string appDir, string dataDir)
        {
            _appDir = appDir;
            _dataDir = dataDir;
            _nodeExe = Path.Combine(appDir, "node.exe");
            _entryScript = Path.Combine(appDir, "dist", "server", "entry.mjs");
            _initScript = Path.Combine(appDir, "scripts", "init-db.ts");
            _backupScript = Path.Combine(appDir, "scripts", "backup-db.ts");
            _logFile = Path.Combine(dataDir, "logs", "servidor.log");
            _portFile = Path.Combine(dataDir, "puerto.txt");
        }

        public bool Iniciar()
        {
            if (!File.Exists(_nodeExe))
            {
                MessageBox.Show(
                    "Falta el componente node.exe en la carpeta del programa.\nVuelve a ejecutar el instalador de SIF-Print.",
                    "SIF-Print",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return false;
            }

            if (!File.Exists(_entryScript))
            {
                MessageBox.Show(
                    "No se encontró la aplicación compilada (dist\\server\\entry.mjs).\nVuelve a ejecutar el instalador de SIF-Print.",
                    "SIF-Print",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return false;
            }

            PrepararDirectoriosYEnv();
            InicializarBaseSiFalta();
            RespaldoDiarioAutomatico();

            int preferredPort = LeerPuertoPreferido();
            _port = BuscarPuertoLibre(preferredPort);

            _uiControl = new Control();
            IntPtr unusedHandle = _uiControl.Handle;

            IniciarTrayIcon();
            IniciarEscuchaCierreExterno();

            if (!IniciarServidorNode())
            {
                OcultarTray();
                return false;
            }

            File.WriteAllText(_portFile, _port.ToString(), Encoding.UTF8);

            if (!EsperarServidorListo())
            {
                DetenerServidorNode();
                OcultarTray();
                DialogResult res = MessageBox.Show(
                    "SIF-Print tardó demasiado en responder al iniciar.\n\n¿Deseas abrir el registro técnico para revisar el error?",
                    "SIF-Print",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning
                );
                if (res == DialogResult.Yes && File.Exists(_logFile))
                {
                    Process.Start("notepad.exe", "\"" + _logFile + "\"");
                }
                return false;
            }

            AbrirYMonitorearVentana();
            return true;
        }

        private void PrepararDirectoriosYEnv()
        {
            Directory.CreateDirectory(_dataDir);
            Directory.CreateDirectory(Path.Combine(_dataDir, "data"));
            Directory.CreateDirectory(Path.Combine(_dataDir, "respaldos"));
            Directory.CreateDirectory(Path.Combine(_dataDir, "logs"));
            Directory.CreateDirectory(Path.Combine(_dataDir, "navegador"));

            string envTarget = Path.Combine(_dataDir, ".env");
            string envBundled = Path.Combine(_appDir, ".env");
            string envTemplate = Path.Combine(_appDir, ".env.ejemplo");
            if (File.Exists(envBundled))
            {
                if (!File.Exists(envTarget) || !TieneTokenApisunatActivo(envTarget))
                {
                    File.Copy(envBundled, envTarget, true);
                }
            }
            else if (!File.Exists(envTarget) && File.Exists(envTemplate))
            {
                File.Copy(envTemplate, envTarget, false);
            }

            if (File.Exists(_logFile))
            {
                FileInfo fi = new FileInfo(_logFile);
                if (fi.Length > 2 * 1024 * 1024)
                {
                    string prev = _logFile + ".anterior";
                    if (File.Exists(prev)) File.Delete(prev);
                    File.Move(_logFile, prev);
                }
            }
        }

        private void InicializarBaseSiFalta()
        {
            string dbPath = Path.Combine(_dataDir, "data", "sif-print.db");
            if (!File.Exists(dbPath) && File.Exists(_initScript))
            {
                EjecutarScriptNode(_initScript, 30000);
            }
        }

        private void RespaldoDiarioAutomatico()
        {
            try
            {
                string dbPath = Path.Combine(_dataDir, "data", "sif-print.db");
                if (!File.Exists(dbPath) || !File.Exists(_backupScript)) return;

                string backupsDir = Path.Combine(_dataDir, "respaldos");
                string todayPrefix = "sif-print-" + DateTime.Now.ToString("yyyyMMdd") + "-";
                string[] existing = Directory.GetFiles(backupsDir, todayPrefix + "*.db");
                if (existing.Length == 0)
                {
                    EjecutarScriptNode(_backupScript, 20000);
                }
            }
            catch
            {
                // No bloquear el inicio si falla el respaldo automático.
            }
        }

        private int EjecutarScriptNode(string scriptPath, int timeoutMs)
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = _nodeExe;
            psi.Arguments = "\"" + scriptPath + "\"";
            psi.WorkingDirectory = _dataDir;
            psi.CreateNoWindow = true;
            psi.UseShellExecute = false;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;

            using (Process p = Process.Start(psi))
            {
                string stdout = p.StandardOutput.ReadToEnd();
                string stderr = p.StandardError.ReadToEnd();
                p.WaitForExit(timeoutMs);
                EscribirLog("SCRIPT " + Path.GetFileName(scriptPath) + ": " + stdout + " " + stderr);
                return p.HasExited ? p.ExitCode : -1;
            }
        }

        private int LeerPuertoPreferido()
        {
            string envFile = Path.Combine(_dataDir, ".env");
            if (File.Exists(envFile))
            {
                foreach (string raw in File.ReadAllLines(envFile))
                {
                    string line = raw.Trim();
                    if (line.StartsWith("#") || !line.StartsWith("PORT=")) continue;
                    int val;
                    if (int.TryParse(line.Substring(5).Trim(), out val) && val >= 1024 && val <= 65535)
                    {
                        return val;
                    }
                }
            }
            return 4321;
        }

        private static int BuscarPuertoLibre(int startPort)
        {
            for (int port = startPort; port < startPort + 30; port++)
            {
                if (EstaPuertoLibre(port)) return port;
            }
            return startPort;
        }

        private static bool EstaPuertoLibre(int port)
        {
            TcpListener listener = null;
            try
            {
                listener = new TcpListener(IPAddress.Loopback, port);
                listener.Start();
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (listener != null)
                {
                    try { listener.Stop(); } catch { }
                }
            }
        }

        private void IniciarTrayIcon()
        {
            Icon appIcon = null;
            try
            {
                appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }
            if (appIcon == null) appIcon = SystemIcons.Application;

            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add("Abrir SIF-Print", null, (s, e) => Program.AbrirNavegador(_appDir, _dataDir, _port, false));
            menu.Items.Add("Hacer copia de seguridad ahora", null, (s, e) => HacerRespaldoManual());
            menu.Items.Add("Abrir carpeta de datos y respaldos", null, (s, e) => Process.Start("explorer.exe", "\"" + _dataDir + "\""));
            menu.Items.Add("Configurar comprobantes (.env)", null, (s, e) => AbrirConfiguracionEnv());
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Salir y cerrar sistema", null, (s, e) => SalirLimpiamente());

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = appIcon;
            _trayIcon.Text = "SIF-Print (activo en puerto " + _port + ")";
            _trayIcon.ContextMenuStrip = menu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += (s, e) => Program.AbrirNavegador(_appDir, _dataDir, _port, false);
        }

        private void SolicitarSalidaDesdeHilo()
        {
            if (_exiting) return;
            try
            {
                if (_uiControl != null && _uiControl.IsHandleCreated && !_uiControl.IsDisposed)
                {
                    _uiControl.BeginInvoke((MethodInvoker)delegate { SalirLimpiamente(); });
                    return;
                }
            }
            catch { }
            SalirLimpiamente();
        }

        private void IniciarEscuchaCierreExterno()
        {
            try
            {
                _shutdownEvent = new EventWaitHandle(false, EventResetMode.ManualReset, @"Local\SIF-Print-Shutdown-Event");
                _shutdownListener = new Thread(() =>
                {
                    _shutdownEvent.WaitOne();
                    SolicitarSalidaDesdeHilo();
                });
                _shutdownListener.IsBackground = true;
                _shutdownListener.Start();
            }
            catch { }
        }

        private bool IniciarServidorNode()
        {
            try
            {
                _logWriter = new StreamWriter(_logFile, true, Encoding.UTF8);
                _logWriter.AutoFlush = true;
                EscribirLog("=== Iniciando SIF-Print en puerto " + _port + " ===");

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = _nodeExe;
                psi.Arguments = "\"" + _entryScript + "\"";
                psi.WorkingDirectory = _dataDir;
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.EnvironmentVariables["HOST"] = "127.0.0.1";
                psi.EnvironmentVariables["PORT"] = _port.ToString();
                psi.EnvironmentVariables["NODE_ENV"] = "production";

                _nodeProcess = new Process();
                _nodeProcess.StartInfo = psi;
                _nodeProcess.EnableRaisingEvents = true;
                _nodeProcess.OutputDataReceived += (s, e) => { if (e.Data != null) EscribirLog(e.Data); };
                _nodeProcess.ErrorDataReceived += (s, e) => { if (e.Data != null) EscribirLog("ERR: " + e.Data); };
                _nodeProcess.Exited += (s, e) =>
                {
                    if (!_exiting)
                    {
                        EscribirLog("El servidor Node terminó inesperadamente.");
                    }
                };

                _nodeProcess.Start();
                _nodeProcess.BeginOutputReadLine();
                _nodeProcess.BeginErrorReadLine();
                return true;
            }
            catch (Exception ex)
            {
                MessageBox.Show("Error al iniciar el servidor interno:\n" + ex.Message, "SIF-Print", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return false;
            }
        }

        private bool EsperarServidorListo()
        {
            string url = "http://127.0.0.1:" + _port + "/login";
            DateTime deadline = DateTime.UtcNow.AddSeconds(15);
            while (DateTime.UtcNow < deadline)
            {
                if (_nodeProcess == null || _nodeProcess.HasExited) return false;
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                    req.Method = "GET";
                    req.Timeout = 1000;
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    {
                        if ((int)resp.StatusCode >= 200 && (int)resp.StatusCode < 400)
                        {
                            return true;
                        }
                    }
                }
                catch
                {
                    // Aún arrancando
                }
                Thread.Sleep(150);
            }
            return false;
        }

        private void AbrirYMonitorearVentana()
        {
            DateTime openedAt = DateTime.UtcNow;
            Process browser = Program.AbrirNavegador(_appDir, _dataDir, _port, true);
            if (browser == null) return;

            Thread watcher = new Thread(() =>
            {
                try
                {
                    browser.WaitForExit();
                    double secondsOpen = (DateTime.UtcNow - openedAt).TotalSeconds;
                    // Si el navegador permaneció abierto (> 3s) y el usuario cerró la ventana,
                    // cerramos el servidor limpiamente. Si salió en < 3s (redirección a otro proceso),
                    // dejamos el ícono en la bandeja del sistema.
                    if (secondsOpen >= 3.0 && !_exiting)
                    {
                        SolicitarSalidaDesdeHilo();
                    }
                    else if (!_exiting && _trayIcon != null)
                    {
                        _trayIcon.ShowBalloonTip(
                            3000,
                            "SIF-Print sigue abierto",
                            "Puedes abrir o cerrar el sistema desde este ícono junto al reloj.",
                            ToolTipIcon.Info
                        );
                    }
                }
                catch { }
            });
            watcher.IsBackground = true;
            watcher.Start();
        }

        private void HacerRespaldoManual()
        {
            try
            {
                if (!File.Exists(_backupScript))
                {
                    MessageBox.Show("No se encontró el script de respaldo.", "SIF-Print", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
                int code = EjecutarScriptNode(_backupScript, 20000);
                if (code == 0)
                {
                    _trayIcon.ShowBalloonTip(
                        4000,
                        "Copia de seguridad creada",
                        "Se guardó una copia en la carpeta 'respaldos'.",
                        ToolTipIcon.Info
                    );
                }
                else
                {
                    MessageBox.Show("No se pudo crear la copia de seguridad. Revisa que ya exista al menos una sesión iniciada.", "SIF-Print", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Error al respaldar:\n" + ex.Message, "SIF-Print", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private static bool TieneTokenApisunatActivo(string envPath)
        {
            try
            {
                foreach (string raw in File.ReadAllLines(envPath))
                {
                    string line = raw.Trim();
                    if (line.StartsWith("#")) continue;
                    if (line.StartsWith("APISUNAT_TOKEN="))
                    {
                        return line.Substring("APISUNAT_TOKEN=".Length).Trim().Length > 0;
                    }
                }
            }
            catch { }
            return false;
        }

        private void AbrirConfiguracionEnv()
        {
            string envPath = Path.Combine(_dataDir, ".env");
            if (!File.Exists(envPath))
            {
                string tpl = Path.Combine(_appDir, ".env.ejemplo");
                if (File.Exists(tpl)) File.Copy(tpl, envPath, false);
                else File.WriteAllText(envPath, "PORT=4321\r\nHOST=127.0.0.1\r\n", Encoding.UTF8);
            }

            using (ConfigApisunatForm dlg = new ConfigApisunatForm(envPath))
            {
                if (dlg.ShowDialog() == DialogResult.OK)
                {
                    ReiniciarServidorTrasConfig();
                }
            }
        }

        private void ReiniciarServidorTrasConfig()
        {
            try
            {
                DetenerServidorNode();
                if (IniciarServidorNode())
                {
                    File.WriteAllText(_portFile, _port.ToString(), Encoding.UTF8);
                    if (EsperarServidorListo())
                    {
                        _trayIcon.ShowBalloonTip(
                            3500,
                            "Configuración aplicada",
                            "SIF-Print ya está usando los nuevos datos de emisión.",
                            ToolTipIcon.Info
                        );
                        return;
                    }
                }
                MessageBox.Show(
                    "Se guardó la configuración, pero hubo un problema al reiniciar el servidor.\nCierra SIF-Print y ábrelo de nuevo.",
                    "SIF-Print",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
            }
            catch (Exception ex)
            {
                MessageBox.Show("Error al reiniciar tras guardar:\n" + ex.Message, "SIF-Print", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void EscribirLog(string line)
        {
            lock (_logLock)
            {
                try
                {
                    if (_logWriter != null)
                    {
                        _logWriter.WriteLine(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " | " + line);
                    }
                }
                catch { }
            }
        }

        private void DetenerServidorNode()
        {
            try
            {
                if (File.Exists(_portFile)) File.Delete(_portFile);
            }
            catch { }

            if (_nodeProcess != null)
            {
                try
                {
                    if (!_nodeProcess.HasExited)
                    {
                        _nodeProcess.Kill();
                        _nodeProcess.WaitForExit(3000);
                    }
                }
                catch { }
                try { _nodeProcess.Dispose(); } catch { }
                _nodeProcess = null;
            }

            lock (_logLock)
            {
                try
                {
                    if (_logWriter != null)
                    {
                        _logWriter.Close();
                        _logWriter.Dispose();
                        _logWriter = null;
                    }
                }
                catch { }
            }
        }

        private void OcultarTray()
        {
            if (_trayIcon != null)
            {
                try
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Dispose();
                }
                catch { }
                _trayIcon = null;
            }
        }

        private void SalirLimpiamente()
        {
            if (_exiting) return;
            _exiting = true;
            DetenerServidorNode();
            OcultarTray();
            Application.Exit();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                DetenerServidorNode();
                OcultarTray();
                if (_uiControl != null)
                {
                    try { _uiControl.Dispose(); } catch { }
                    _uiControl = null;
                }
                if (_shutdownEvent != null)
                {
                    try { _shutdownEvent.Dispose(); } catch { }
                    _shutdownEvent = null;
                }
            }
            base.Dispose(disposing);
        }
    }

    sealed class ConfigApisunatForm : Form
    {
        private readonly string _envPath;
        private readonly TextBox _txtToken;
        private readonly TextBox _txtRuc;
        private readonly TextBox _txtRazon;
        private readonly TextBox _txtDireccion;
        private readonly TextBox _txtSerieBoleta;
        private readonly TextBox _txtSerieFactura;

        public ConfigApisunatForm(string envPath)
        {
            _envPath = envPath;
            Text = "Configurar comprobantes (APISUNAT pruebas)";
            ClientSize = new Size(490, 355);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.White;
            Font = new Font("Segoe UI", 9.5f);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            Dictionary<string, string> valores = LeerEnv(envPath);

            Label lblInfo = new Label();
            lblInfo.Text = "Completa los datos de tu organización de pruebas en sandbox.apisunat.pe:";
            lblInfo.Location = new Point(20, 14);
            lblInfo.Size = new Size(450, 22);
            lblInfo.ForeColor = Color.FromArgb(51, 65, 85);

            _txtToken = AgregarCampo("Token APISUNAT:", ObtenerValor(valores, "APISUNAT_TOKEN"), 44, true);
            _txtRuc = AgregarCampo("RUC del emisor (11 dígitos):", ObtenerValor(valores, "EMISOR_RUC"), 96, false);
            _txtRazon = AgregarCampo("Razón social:", ObtenerValor(valores, "EMISOR_RAZON_SOCIAL"), 148, false);
            _txtDireccion = AgregarCampo("Dirección fiscal:", ObtenerValor(valores, "EMISOR_DIRECCION"), 200, false);

            Label lblBoleta = new Label();
            lblBoleta.Text = "Serie boleta:";
            lblBoleta.Location = new Point(20, 254);
            lblBoleta.AutoSize = true;
            _txtSerieBoleta = new TextBox();
            _txtSerieBoleta.Location = new Point(20, 274);
            _txtSerieBoleta.Size = new Size(100, 25);
            _txtSerieBoleta.Text = string.IsNullOrEmpty(ObtenerValor(valores, "APISUNAT_SERIE_BOLETA")) ? "B001" : ObtenerValor(valores, "APISUNAT_SERIE_BOLETA");

            Label lblFactura = new Label();
            lblFactura.Text = "Serie factura:";
            lblFactura.Location = new Point(140, 254);
            lblFactura.AutoSize = true;
            _txtSerieFactura = new TextBox();
            _txtSerieFactura.Location = new Point(140, 274);
            _txtSerieFactura.Size = new Size(100, 25);
            _txtSerieFactura.Text = string.IsNullOrEmpty(ObtenerValor(valores, "APISUNAT_SERIE_FACTURA")) ? "F001" : ObtenerValor(valores, "APISUNAT_SERIE_FACTURA");

            Button btnManual = new Button();
            btnManual.Text = "Editar .env en Bloc de notas";
            btnManual.Size = new Size(190, 30);
            btnManual.Location = new Point(20, 312);
            btnManual.Click += (s, e) => Process.Start("notepad.exe", "\"" + _envPath + "\"");

            Button btnSave = new Button();
            btnSave.Text = "Guardar y aplicar";
            btnSave.Size = new Size(130, 30);
            btnSave.Location = new Point(248, 312);
            btnSave.BackColor = Color.FromArgb(0, 140, 190);
            btnSave.ForeColor = Color.White;
            btnSave.FlatStyle = FlatStyle.Flat;
            btnSave.FlatAppearance.BorderSize = 0;
            btnSave.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            btnSave.Click += (s, e) => Guardar();

            Button btnCancel = new Button();
            btnCancel.Text = "Cancelar";
            btnCancel.Size = new Size(84, 30);
            btnCancel.Location = new Point(386, 312);
            btnCancel.Click += (s, e) => { DialogResult = DialogResult.Cancel; Close(); };

            Controls.Add(lblInfo);
            Controls.Add(lblBoleta);
            Controls.Add(_txtSerieBoleta);
            Controls.Add(lblFactura);
            Controls.Add(_txtSerieFactura);
            Controls.Add(btnManual);
            Controls.Add(btnSave);
            Controls.Add(btnCancel);
            AcceptButton = btnSave;
        }

        private TextBox AgregarCampo(string etiqueta, string valor, int y, bool ocultar)
        {
            Label lbl = new Label();
            lbl.Text = etiqueta;
            lbl.Location = new Point(20, y);
            lbl.AutoSize = true;

            TextBox txt = new TextBox();
            txt.Location = new Point(20, y + 20);
            txt.Size = new Size(450, 25);
            txt.Text = valor;
            if (ocultar) txt.UseSystemPasswordChar = true;

            Controls.Add(lbl);
            Controls.Add(txt);
            return txt;
        }

        private static string ObtenerValor(Dictionary<string, string> map, string clave)
        {
            string val;
            return map.TryGetValue(clave, out val) ? val : "";
        }

        private static Dictionary<string, string> LeerEnv(string path)
        {
            Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (!File.Exists(path)) return map;
            foreach (string raw in File.ReadAllLines(path, Encoding.UTF8))
            {
                string line = raw.Trim();
                if (string.IsNullOrEmpty(line) || line.StartsWith("#")) continue;
                int eq = line.IndexOf('=');
                if (eq <= 0) continue;
                string k = line.Substring(0, eq).Trim();
                string v = line.Substring(eq + 1).Trim();
                if (v.Length >= 2 && ((v.StartsWith("\"") && v.EndsWith("\"")) || (v.StartsWith("'") && v.EndsWith("'"))))
                {
                    v = v.Substring(1, v.Length - 2);
                }
                map[k] = v;
            }
            return map;
        }

        private void Guardar()
        {
            string token = _txtToken.Text.Trim();
            string ruc = _txtRuc.Text.Trim();
            string razon = _txtRazon.Text.Trim();
            string dir = _txtDireccion.Text.Trim();
            string boleta = _txtSerieBoleta.Text.Trim().ToUpperInvariant();
            string factura = _txtSerieFactura.Text.Trim().ToUpperInvariant();

            if (string.IsNullOrEmpty(token) || ruc.Length != 11 || string.IsNullOrEmpty(razon) || string.IsNullOrEmpty(dir))
            {
                MessageBox.Show(
                    "Completa el Token, el RUC de 11 dígitos, la Razón social y la Dirección.",
                    "Datos incompletos",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
                return;
            }

            Dictionary<string, string> actual = LeerEnv(_envPath);
            actual["APISUNAT_TOKEN"] = token;
            actual["EMISOR_RUC"] = ruc;
            actual["EMISOR_RAZON_SOCIAL"] = razon;
            actual["EMISOR_DIRECCION"] = dir;
            if (!string.IsNullOrEmpty(boleta)) actual["APISUNAT_SERIE_BOLETA"] = boleta;
            if (!string.IsNullOrEmpty(factura)) actual["APISUNAT_SERIE_FACTURA"] = factura;
            if (!actual.ContainsKey("PORT")) actual["PORT"] = "4321";
            if (!actual.ContainsKey("HOST")) actual["HOST"] = "127.0.0.1";

            List<string> lines = new List<string>();
            foreach (KeyValuePair<string, string> kv in actual)
            {
                string val = kv.Value.Contains("#") ? "\"" + kv.Value.Replace("\"", "\\\"") + "\"" : kv.Value;
                lines.Add(kv.Key + "=" + val);
            }
            File.WriteAllLines(_envPath, lines.ToArray(), new UTF8Encoding(false));

            DialogResult = DialogResult.OK;
            Close();
        }
    }
}
