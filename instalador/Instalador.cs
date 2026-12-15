using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace SifPrintInstaller
{
    static class Program
    {
        public const string AppName = "SIF-Print";
        public const string AppVersion = "1.0.0";
        public const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\SIF-Print";

        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            bool uninstall = false;
            foreach (string arg in args)
            {
                if (string.Equals(arg, "--desinstalar", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(arg, "/desinstalar", StringComparison.OrdinalIgnoreCase))
                {
                    uninstall = true;
                }
            }

            if (uninstall)
            {
                Application.Run(new UninstallForm());
            }
            else
            {
                Application.Run(new InstallForm());
            }
        }

        public static string GetInstallDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs",
                AppName
            );
        }

        public static string GetDataDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                AppName
            );
        }

        public static string GetDesktopShortcutPath()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                AppName + ".lnk"
            );
        }

        public static string GetStartMenuDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.StartMenu),
                "Programs",
                AppName
            );
        }

        public static void DetenerInstanciasEnEjecucion(string installDir)
        {
            try
            {
                using (EventWaitHandle ev = EventWaitHandle.OpenExisting(@"Local\SIF-Print-Shutdown-Event"))
                {
                    ev.Set();
                }
            }
            catch { }

            for (int i = 0; i < 20; i++)
            {
                bool running = false;
                try
                {
                    using (Mutex m = Mutex.OpenExisting(@"Local\SIF-Print-Launcher-Mutex"))
                    {
                        running = true;
                    }
                }
                catch { }
                if (!running) break;
                Thread.Sleep(200);
            }

            // Asegurar que no queden procesos bloqueando archivos dentro de installDir
            string normalizedDir = installDir.TrimEnd('\\') + "\\";
            foreach (string procName in new[] { "SIF-Print", "node" })
            {
                foreach (Process p in Process.GetProcessesByName(procName))
                {
                    try
                    {
                        string file = p.MainModule != null ? p.MainModule.FileName : null;
                        if (!string.IsNullOrEmpty(file) &&
                            file.StartsWith(normalizedDir, StringComparison.OrdinalIgnoreCase))
                        {
                            p.Kill();
                            p.WaitForExit(3000);
                        }
                    }
                    catch { }
                    finally
                    {
                        try { p.Dispose(); } catch { }
                    }
                }
            }
        }

        public static void CrearAccesoDirecto(string shortcutPath, string targetPath, string arguments, string workingDir, string iconPath, string description)
        {
            string dir = Path.GetDirectoryName(shortcutPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(shellType);
            object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { shortcutPath });
            Type shortcutType = shortcut.GetType();

            shortcutType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
            if (!string.IsNullOrEmpty(arguments))
            {
                shortcutType.InvokeMember("Arguments", BindingFlags.SetProperty, null, shortcut, new object[] { arguments });
            }
            if (!string.IsNullOrEmpty(workingDir))
            {
                shortcutType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDir });
            }
            if (!string.IsNullOrEmpty(iconPath))
            {
                shortcutType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { iconPath });
            }
            if (!string.IsNullOrEmpty(description))
            {
                shortcutType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { description });
            }
            shortcutType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
        }
    }

    sealed class InstallForm : Form
    {
        private CheckBox _chkDesktop;
        private CheckBox _chkStartMenu;
        private CheckBox _chkLaunch;
        private ProgressBar _progress;
        private Label _lblStatus;
        private Button _btnInstall;
        private Button _btnCancel;
        private volatile bool _installing = false;

        public InstallForm()
        {
            Text = "Instalador de SIF-Print";
            ClientSize = new Size(500, 360);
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

            Panel header = new Panel();
            header.Dock = DockStyle.Top;
            header.Height = 78;
            header.BackColor = Color.FromArgb(20, 24, 31);

            PictureBox pic = new PictureBox();
            pic.Size = new Size(44, 44);
            pic.Location = new Point(20, 17);
            pic.SizeMode = PictureBoxSizeMode.StretchImage;
            if (Icon != null) pic.Image = Icon.ToBitmap();

            Label lblTitle = new Label();
            lblTitle.Text = "SIF-Print";
            lblTitle.ForeColor = Color.White;
            lblTitle.Font = new Font("Segoe UI", 15f, FontStyle.Bold);
            lblTitle.AutoSize = true;
            lblTitle.Location = new Point(76, 14);

            Label lblSub = new Label();
            lblSub.Text = "Asistente de instalación rápida para Windows";
            lblSub.ForeColor = Color.FromArgb(203, 213, 225);
            lblSub.Font = new Font("Segoe UI", 9.5f);
            lblSub.AutoSize = true;
            lblSub.Location = new Point(78, 44);

            header.Controls.Add(pic);
            header.Controls.Add(lblTitle);
            header.Controls.Add(lblSub);

            Label lblIntro = new Label();
            lblIntro.Text =
                "Este asistente instalará SIF-Print listo para usar con un solo clic.\n\n" +
                "• Programa: " + Program.GetInstallDir() + "\n" +
                "• Datos y respaldos: " + Program.GetDataDir() + "\n" +
                "  (Si ya usabas SIF-Print, tus ventas y clientes se conservan).";
            lblIntro.Location = new Point(22, 94);
            lblIntro.Size = new Size(456, 86);
            lblIntro.ForeColor = Color.FromArgb(30, 41, 59);

            _chkDesktop = new CheckBox();
            _chkDesktop.Text = "Crear acceso directo en el Escritorio (recomendado)";
            _chkDesktop.Checked = true;
            _chkDesktop.AutoSize = true;
            _chkDesktop.Location = new Point(24, 188);

            _chkStartMenu = new CheckBox();
            _chkStartMenu.Text = "Agregar al Menú Inicio";
            _chkStartMenu.Checked = true;
            _chkStartMenu.AutoSize = true;
            _chkStartMenu.Location = new Point(24, 214);

            _chkLaunch = new CheckBox();
            _chkLaunch.Text = "Abrir SIF-Print automáticamente al terminar";
            _chkLaunch.Checked = true;
            _chkLaunch.AutoSize = true;
            _chkLaunch.Location = new Point(24, 240);

            _lblStatus = new Label();
            _lblStatus.Text = "Haz clic en Instalar para comenzar.";
            _lblStatus.Location = new Point(22, 274);
            _lblStatus.Size = new Size(456, 20);
            _lblStatus.ForeColor = Color.FromArgb(71, 85, 105);

            _progress = new ProgressBar();
            _progress.Location = new Point(22, 298);
            _progress.Size = new Size(456, 16);
            _progress.Minimum = 0;
            _progress.Maximum = 100;

            _btnInstall = new Button();
            _btnInstall.Text = "Instalar";
            _btnInstall.Size = new Size(110, 32);
            _btnInstall.Location = new Point(256, 322);
            _btnInstall.BackColor = Color.FromArgb(0, 140, 190);
            _btnInstall.ForeColor = Color.White;
            _btnInstall.FlatStyle = FlatStyle.Flat;
            _btnInstall.FlatAppearance.BorderSize = 0;
            _btnInstall.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            _btnInstall.Click += (s, e) => IniciarInstalacion();

            _btnCancel = new Button();
            _btnCancel.Text = "Cancelar";
            _btnCancel.Size = new Size(100, 32);
            _btnCancel.Location = new Point(378, 322);
            _btnCancel.Click += (s, e) => Close();

            Controls.Add(header);
            Controls.Add(lblIntro);
            Controls.Add(_chkDesktop);
            Controls.Add(_chkStartMenu);
            Controls.Add(_chkLaunch);
            Controls.Add(_lblStatus);
            Controls.Add(_progress);
            Controls.Add(_btnInstall);
            Controls.Add(_btnCancel);

            AcceptButton = _btnInstall;
            FormClosing += (s, e) =>
            {
                if (_installing) e.Cancel = true;
            };
        }

        private void ActualizarEstado(int pct, string msg)
        {
            if (InvokeRequired)
            {
                BeginInvoke((MethodInvoker)delegate { ActualizarEstado(pct, msg); });
                return;
            }
            _progress.Value = Math.Max(0, Math.Min(100, pct));
            _lblStatus.Text = msg;
        }

        private void IniciarInstalacion()
        {
            if (_installing) return;
            _installing = true;
            _btnInstall.Enabled = false;
            _btnCancel.Enabled = false;
            _chkDesktop.Enabled = false;
            _chkStartMenu.Enabled = false;
            _chkLaunch.Enabled = false;

            bool createDesktop = _chkDesktop.Checked;
            bool createStartMenu = _chkStartMenu.Checked;
            bool launchAfter = _chkLaunch.Checked;

            Thread worker = new Thread(() =>
            {
                try
                {
                    EjecutarInstalacion(createDesktop, createStartMenu, launchAfter);
                }
                catch (Exception ex)
                {
                    BeginInvoke((MethodInvoker)delegate
                    {
                        _installing = false;
                        _btnInstall.Enabled = true;
                        _btnCancel.Enabled = true;
                        ActualizarEstado(0, "Ocurrió un error en la instalación.");
                        MessageBox.Show(
                            "No se pudo completar la instalación.\n\nDetalle: " + ex.Message,
                            "SIF-Print",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error
                        );
                    });
                }
            });
            worker.IsBackground = true;
            worker.Start();
        }

        private void EjecutarInstalacion(bool createDesktop, bool createStartMenu, bool launchAfter)
        {
            string installDir = Program.GetInstallDir();
            string dataDir = Program.GetDataDir();

            ActualizarEstado(5, "Cerrando instancias abiertas de SIF-Print...");
            Program.DetenerInstanciasEnEjecucion(installDir);

            ActualizarEstado(10, "Preparando carpeta de instalación...");
            Directory.CreateDirectory(installDir);
            foreach (string cleanSub in new[] { "dist", "node_modules", "scripts", "seed-data" })
            {
                string targetSub = Path.Combine(installDir, cleanSub);
                if (Directory.Exists(targetSub))
                {
                    Directory.Delete(targetSub, true);
                }
            }

            ActualizarEstado(15, "Copiando archivos del sistema...");
            using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("SIFPrintPayload.zip"))
            {
                if (resStream == null)
                {
                    throw new InvalidOperationException("El instalador no contiene el paquete interno (SIFPrintPayload.zip).");
                }

                using (ZipArchive archive = new ZipArchive(resStream, ZipArchiveMode.Read))
                {
                    int total = Math.Max(1, archive.Entries.Count);
                    int index = 0;
                    string fullInstallRoot = Path.GetFullPath(installDir).TrimEnd('\\') + "\\";

                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        index++;
                        string relative = entry.FullName.Replace('/', '\\');
                        string destPath = Path.GetFullPath(Path.Combine(installDir, relative));
                        if (!destPath.StartsWith(fullInstallRoot, StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }

                        if (string.IsNullOrEmpty(entry.Name))
                        {
                            Directory.CreateDirectory(destPath);
                        }
                        else
                        {
                            Directory.CreateDirectory(Path.GetDirectoryName(destPath));
                            using (Stream src = entry.Open())
                            using (FileStream dst = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None))
                            {
                                src.CopyTo(dst);
                            }
                        }

                        if (index % 25 == 0 || index == total)
                        {
                            int pct = 15 + (int)(60.0 * index / total);
                            ActualizarEstado(pct, "Instalando archivos (" + index + " de " + total + ")...");
                        }
                    }
                }
            }

            ActualizarEstado(80, "Registrando desinstalador...");
            string uninstallerPath = Path.Combine(installDir, "Desinstalar-SIF-Print.exe");
            File.Copy(Application.ExecutablePath, uninstallerPath, true);

            ActualizarEstado(85, "Preparando carpeta de datos y base de datos...");
            Directory.CreateDirectory(dataDir);
            Directory.CreateDirectory(Path.Combine(dataDir, "data"));
            Directory.CreateDirectory(Path.Combine(dataDir, "respaldos"));
            Directory.CreateDirectory(Path.Combine(dataDir, "logs"));

            string envTarget = Path.Combine(dataDir, ".env");
            string envBundled = Path.Combine(installDir, ".env");
            string envTemplate = Path.Combine(installDir, ".env.ejemplo");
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

            string nodeExe = Path.Combine(installDir, "node.exe");
            string initScript = Path.Combine(installDir, "scripts", "init-db.ts");
            string backupScript = Path.Combine(installDir, "scripts", "backup-db.ts");
            string dbTarget = Path.Combine(dataDir, "data", "sif-print.db");
            string seedDb = Path.Combine(installDir, "seed-data", "sif-print.db");
            bool hadDbBefore = File.Exists(dbTarget);

            if (hadDbBefore && File.Exists(nodeExe) && File.Exists(backupScript))
            {
                EjecutarNode(nodeExe, "\"" + backupScript + "\"", dataDir, 20000);
            }

            if (File.Exists(seedDb))
            {
                bool reemplazarPorSeed = !hadDbBefore || BaseEstaVacia(nodeExe, installDir, dataDir);
                if (reemplazarPorSeed)
                {
                    foreach (string aux in new[] { dbTarget + "-wal", dbTarget + "-shm" })
                    {
                        if (File.Exists(aux)) File.Delete(aux);
                    }
                    File.Copy(seedDb, dbTarget, true);
                }
            }

            if (File.Exists(nodeExe) && File.Exists(initScript))
            {
                EjecutarNode(nodeExe, "\"" + initScript + "\"", dataDir, 30000);
            }

            ActualizarEstado(93, "Creando accesos directos...");
            string launcherExe = Path.Combine(installDir, "SIF-Print.exe");
            string iconPath = Path.Combine(installDir, "sif-print.ico");

            if (createDesktop)
            {
                Program.CrearAccesoDirecto(
                    Program.GetDesktopShortcutPath(),
                    launcherExe,
                    null,
                    installDir,
                    iconPath,
                    "Abrir SIF-Print"
                );
            }

            if (createStartMenu)
            {
                string startMenuDir = Program.GetStartMenuDir();
                Program.CrearAccesoDirecto(
                    Path.Combine(startMenuDir, "SIF-Print.lnk"),
                    launcherExe,
                    null,
                    installDir,
                    iconPath,
                    "Abrir SIF-Print"
                );
                Program.CrearAccesoDirecto(
                    Path.Combine(startMenuDir, "Desinstalar SIF-Print.lnk"),
                    uninstallerPath,
                    "--desinstalar",
                    installDir,
                    iconPath,
                    "Desinstalar SIF-Print"
                );
            }

            RegistrarDesinstaladorEnWindows(installDir, uninstallerPath, iconPath);

            ActualizarEstado(100, "Instalación completada.");
            BeginInvoke((MethodInvoker)delegate
            {
                _installing = false;
                string extra = hadDbBefore
                    ? "Se conservaron tus datos existentes."
                    : "Cuentas de prueba iniciales:\n• Administrador: admin@sifprint.test / Admin123!\n• Vendedor: vendedor@sifprint.test / Vendedor123!";

                MessageBox.Show(
                    "SIF-Print se instaló correctamente.\n\n" +
                    extra + "\n\n" +
                    "Puedes abrirlo siempre desde el ícono 'SIF-Print' en el Escritorio.",
                    "Instalación completada",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );

                if (launchAfter && File.Exists(launcherExe))
                {
                    Process.Start(new ProcessStartInfo(launcherExe) { WorkingDirectory = installDir });
                }
                Close();
            });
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

        private static int EjecutarNode(string nodeExe, string arguments, string workingDir, int timeoutMs)
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = nodeExe;
            psi.Arguments = arguments;
            psi.WorkingDirectory = workingDir;
            psi.CreateNoWindow = true;
            psi.UseShellExecute = false;
            using (Process p = Process.Start(psi))
            {
                p.WaitForExit(timeoutMs);
                return p.HasExited ? p.ExitCode : -1;
            }
        }

        private static bool BaseEstaVacia(string nodeExe, string installDir, string dataDir)
        {
            if (!File.Exists(nodeExe)) return false;
            try
            {
                string checkScript = Path.Combine(installDir, "node_modules", "better-sqlite3", "package.json");
                if (!File.Exists(checkScript)) return false;
                string code =
                    "import Database from './node_modules/better-sqlite3/lib/index.js';" +
                    "const db = new Database(process.argv[1], { readonly: true });" +
                    "const c = (t) => { try { return db.prepare('SELECT count(*) AS n FROM ' + t).get().n; } catch { return 0; } };" +
                    "const vacia = c('productos') === 0 && c('clientes') === 0 && c('ventas') === 0;" +
                    "db.close(); process.exit(vacia ? 0 : 10);";
                string dbPath = Path.Combine(dataDir, "data", "sif-print.db");
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = nodeExe;
                psi.Arguments = "--input-type=module -e \"" + code.Replace("\"", "\\\"") + "\" \"" + dbPath + "\"";
                psi.WorkingDirectory = installDir;
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                using (Process p = Process.Start(psi))
                {
                    p.WaitForExit(10000);
                    return p.HasExited && p.ExitCode == 0;
                }
            }
            catch
            {
                return false;
            }
        }

        private static void RegistrarDesinstaladorEnWindows(string installDir, string uninstallerPath, string iconPath)
        {
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(Program.UninstallKey))
            {
                key.SetValue("DisplayName", Program.AppName);
                key.SetValue("DisplayVersion", Program.AppVersion);
                key.SetValue("Publisher", "SIF-Print");
                key.SetValue("DisplayIcon", iconPath);
                key.SetValue("InstallLocation", installDir);
                key.SetValue("UninstallString", "\"" + uninstallerPath + "\" --desinstalar");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }
    }

    sealed class UninstallForm : Form
    {
        private CheckBox _chkDeleteData;

        public UninstallForm()
        {
            Text = "Desinstalar SIF-Print";
            ClientSize = new Size(440, 220);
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

            Label lbl = new Label();
            lbl.Text = "¿Deseas desinstalar SIF-Print de este equipo?\n\nSe eliminará el programa y sus accesos directos.";
            lbl.Location = new Point(22, 22);
            lbl.Size = new Size(396, 56);

            _chkDeleteData = new CheckBox();
            _chkDeleteData.Text = "Eliminar también mis datos, ventas y copias de seguridad\n(" + Program.GetDataDir() + ")";
            _chkDeleteData.Checked = false;
            _chkDeleteData.Location = new Point(22, 88);
            _chkDeleteData.Size = new Size(396, 48);

            Button btnUninstall = new Button();
            btnUninstall.Text = "Desinstalar";
            btnUninstall.Size = new Size(110, 32);
            btnUninstall.Location = new Point(200, 166);
            btnUninstall.BackColor = Color.FromArgb(190, 24, 93);
            btnUninstall.ForeColor = Color.White;
            btnUninstall.FlatStyle = FlatStyle.Flat;
            btnUninstall.FlatAppearance.BorderSize = 0;
            btnUninstall.Click += (s, e) => EjecutarDesinstalacion();

            Button btnCancel = new Button();
            btnCancel.Text = "Cancelar";
            btnCancel.Size = new Size(100, 32);
            btnCancel.Location = new Point(318, 166);
            btnCancel.Click += (s, e) => Close();

            Controls.Add(lbl);
            Controls.Add(_chkDeleteData);
            Controls.Add(btnUninstall);
            Controls.Add(btnCancel);
        }

        private void EjecutarDesinstalacion()
        {
            string installDir = Program.GetInstallDir();
            string dataDir = Program.GetDataDir();

            Program.DetenerInstanciasEnEjecucion(installDir);

            try
            {
                string desktopLnk = Program.GetDesktopShortcutPath();
                if (File.Exists(desktopLnk)) File.Delete(desktopLnk);

                string startMenuDir = Program.GetStartMenuDir();
                if (Directory.Exists(startMenuDir)) Directory.Delete(startMenuDir, true);

                Registry.CurrentUser.DeleteSubKeyTree(Program.UninstallKey, false);

                if (_chkDeleteData.Checked && Directory.Exists(dataDir))
                {
                    Directory.Delete(dataDir, true);
                }

                // Programar borrado de la carpeta del programa al cerrarse este .exe
                if (Directory.Exists(installDir))
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = "cmd.exe";
                    psi.Arguments = "/c timeout /t 2 /nobreak >nul & rmdir /s /q \"" + installDir + "\"";
                    psi.CreateNoWindow = true;
                    psi.UseShellExecute = false;
                    psi.WorkingDirectory = Path.GetTempPath();
                    Process.Start(psi);
                }

                MessageBox.Show(
                    "SIF-Print fue desinstalado correctamente.",
                    "Desinstalación completada",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
                Close();
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "No se pudo completar la desinstalación.\n\nDetalle: " + ex.Message,
                    "SIF-Print",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }
    }
}
