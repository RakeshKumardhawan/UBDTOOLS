using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace EVedhikaUBDDeploymentTool.Helpers
{
    /// <summary>
    /// Compact always-on-top Floating Traffic Light HUD for Grama Panchayat & Mandal operators.
    /// Shows live System Readiness + USB DSC Token status with 1-Click Auto-Fix & In-App UBD launch.
    /// </summary>
    public class FloatingTrafficHudForm : Form
    {
        private readonly Label _lblSysLight;
        private readonly Label _lblDscLight;
        private readonly Label _lblPortalLight;
        private readonly Button _btnFipsToggle;
        private readonly Button _btnFix;
        private readonly Button _btnOpenUbd;
        private readonly Button _btnClose;

        private readonly Action _onQuickFix;
        private readonly Action _onOpenUbd;
        private readonly Action _onToggleFips;

        private bool _dragging = false;
        private Point _dragCursorPoint;
        private Point _dragFormPoint;

        [DllImport("gdi32.dll", EntryPoint = "CreateRoundRectRgn")]
        private static extern IntPtr CreateRoundRectRgn(int nLeftRect, int nTopRect, int nRightRect, int nBottomRect, int nWidthEllipse, int nHeightEllipse);

        public FloatingTrafficHudForm(Action onQuickFix, Action onOpenUbd, Action onToggleFips = null)
        {
            _onQuickFix = onQuickFix;
            _onOpenUbd = onOpenUbd;
            _onToggleFips = onToggleFips;

            this.FormBorderStyle = FormBorderStyle.None;
            this.TopMost = true;
            this.ShowInTaskbar = false;
            this.StartPosition = FormStartPosition.Manual;
            this.Size = new Size(424, 42);
            this.BackColor = Color.FromArgb(15, 23, 42);

            try
            {
                Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                this.Location = new Point(wa.Right - this.Width - 18, wa.Top + 14);
                this.Region = Region.FromHrgn(CreateRoundRectRgn(0, 0, this.Width, this.Height, 14, 14));
            }
            catch { }

            _lblSysLight = new Label
            {
                Text = "● SYS",
                Font = new Font("Segoe UI", 8.5F, FontStyle.Bold),
                ForeColor = Color.FromArgb(52, 211, 153),
                AutoSize = true,
                Location = new Point(10, 12),
                Cursor = Cursors.SizeAll,
                UseMnemonic = false
            };

            _lblDscLight = new Label
            {
                Text = "● DSC",
                Font = new Font("Segoe UI", 8.5F, FontStyle.Bold),
                ForeColor = Color.FromArgb(248, 113, 113),
                AutoSize = true,
                Location = new Point(62, 12),
                Cursor = Cursors.SizeAll,
                UseMnemonic = false
            };

            _lblPortalLight = new Label
            {
                Text = "● UBD",
                Font = new Font("Segoe UI", 8.5F, FontStyle.Bold),
                ForeColor = Color.FromArgb(52, 211, 153),
                AutoSize = true,
                Location = new Point(116, 12),
                Cursor = Cursors.SizeAll,
                UseMnemonic = false
            };

            _btnFipsToggle = new Button
            {
                Text = "AUTO FIPS",
                Font = new Font("Segoe UI", 8F, FontStyle.Bold),
                Size = new Size(74, 26),
                Location = new Point(168, 8),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(217, 119, 6),
                ForeColor = Color.White,
                Cursor = Cursors.Hand,
                UseMnemonic = false
            };
            _btnFipsToggle.FlatAppearance.BorderSize = 0;
            _btnFipsToggle.Click += delegate { _onToggleFips?.Invoke(); };

            _btnFix = new Button
            {
                Text = "1-Click Fix",
                Font = new Font("Segoe UI", 8F, FontStyle.Bold),
                Size = new Size(76, 26),
                Location = new Point(248, 8),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(16, 185, 129),
                ForeColor = Color.White,
                Cursor = Cursors.Hand,
                UseMnemonic = false
            };
            _btnFix.FlatAppearance.BorderSize = 0;
            _btnFix.Click += delegate { _onQuickFix?.Invoke(); };

            _btnOpenUbd = new Button
            {
                Text = "UBD",
                Font = new Font("Segoe UI", 8F, FontStyle.Bold),
                Size = new Size(56, 26),
                Location = new Point(330, 8),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(79, 70, 229),
                ForeColor = Color.White,
                Cursor = Cursors.Hand,
                UseMnemonic = false
            };
            _btnOpenUbd.FlatAppearance.BorderSize = 0;
            _btnOpenUbd.Click += delegate { _onOpenUbd?.Invoke(); };

            _btnClose = new Button
            {
                Text = "×",
                Font = new Font("Segoe UI", 10F, FontStyle.Bold),
                Size = new Size(24, 26),
                Location = new Point(392, 8),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.Transparent,
                ForeColor = Color.FromArgb(148, 163, 184),
                Cursor = Cursors.Hand,
                UseMnemonic = false
            };
            _btnClose.FlatAppearance.BorderSize = 0;
            _btnClose.Click += delegate { this.Hide(); };

            this.Controls.Add(_lblSysLight);
            this.Controls.Add(_lblDscLight);
            this.Controls.Add(_lblPortalLight);
            this.Controls.Add(_btnFipsToggle);
            this.Controls.Add(_btnFix);
            this.Controls.Add(_btnOpenUbd);
            this.Controls.Add(_btnClose);

            AttachDrag(this);
            AttachDrag(_lblSysLight);
            AttachDrag(_lblDscLight);
            AttachDrag(_lblPortalLight);
        }

        private void AttachDrag(Control c)
        {
            c.MouseDown += (s, e) =>
            {
                if (e.Button == MouseButtons.Left)
                {
                    _dragging = true;
                    _dragCursorPoint = Cursor.Position;
                    _dragFormPoint = this.Location;
                }
            };
            c.MouseMove += (s, e) =>
            {
                if (_dragging)
                {
                    Point diff = Point.Subtract(Cursor.Position, new Size(_dragCursorPoint));
                    this.Location = Point.Add(_dragFormPoint, new Size(diff));
                }
            };
            c.MouseUp += (s, e) => { _dragging = false; };
        }

        public void UpdateFipsIndicator(string modeLabel, bool bothReady)
        {
            try
            {
                if (this.IsDisposed || _btnFipsToggle == null || _btnFipsToggle.IsDisposed) return;
                if (this.InvokeRequired)
                {
                    if (this.IsHandleCreated)
                    {
                        this.BeginInvoke((MethodInvoker)delegate { UpdateFipsIndicator(modeLabel, bothReady); });
                    }
                    return;
                }

                string upper = (modeLabel ?? "").ToUpperInvariant();
                if (upper.Contains("140-2"))
                {
                    _btnFipsToggle.Text = "AUTO 140-2";
                    _btnFipsToggle.BackColor = Color.FromArgb(217, 119, 6); // Amber for Pre-21-Sep 140-2
                }
                else if (upper.Contains("140-3"))
                {
                    _btnFipsToggle.Text = "AUTO 140-3";
                    _btnFipsToggle.BackColor = Color.FromArgb(8, 145, 178); // Cyan for Post-21-Sep 140-3
                }
                else
                {
                    _btnFipsToggle.Text = bothReady ? "DUAL AUTO" : "AUTO FIPS";
                    _btnFipsToggle.BackColor = Color.FromArgb(16, 185, 129);
                }
            }
            catch { }
        }

        public void UpdateLights(bool sysOk, bool dscReady, bool ubdOnline, string dscTooltip = "")
        {
            try
            {
                if (this.IsDisposed) return;
                if (this.InvokeRequired)
                {
                    if (this.IsHandleCreated)
                    {
                        this.BeginInvoke((MethodInvoker)delegate { UpdateLights(sysOk, dscReady, ubdOnline, dscTooltip); });
                    }
                    return;
                }

                _lblSysLight.ForeColor = sysOk ? Color.FromArgb(52, 211, 153) : Color.FromArgb(251, 191, 36);
                _lblDscLight.ForeColor = dscReady ? Color.FromArgb(52, 211, 153) : Color.FromArgb(248, 113, 113);
                _lblDscLight.Text = dscReady ? "● DSC" : "● NO DSC";
                _lblPortalLight.ForeColor = ubdOnline ? Color.FromArgb(52, 211, 153) : Color.FromArgb(248, 113, 113);
            }
            catch { }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            using (var pen = new Pen(Color.FromArgb(51, 65, 85), 1))
            {
                e.Graphics.DrawRectangle(pen, 0, 0, this.Width - 1, this.Height - 1);
            }
        }
    }
}
