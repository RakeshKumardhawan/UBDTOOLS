using System;
using System.Drawing;
using System.Windows.Forms;

namespace EVedhikaUBDDeploymentTool
{
    /// <summary>
    /// Mandatory Uninstall Reason Gate Dialog.
    /// Strictly blocks uninstallation of E-Vedhika UBD Deployment Tool unless the user
    /// selects one of the predefined reasons or enters a clear explanation.
    /// Closing or cancelling this dialog immediately aborts uninstallation.
    /// </summary>
    public class UninstallReasonDialog : Form
    {
        private RadioButton[] _reasonRadios;
        private TextBox _txtCustomDetails;
        private Label _lblValidation;
        private Button _btnConfirmUninstall;
        private Button _btnCancelKeepApp;

        public string SelectedCategory { get; private set; } = string.Empty;
        public string AdditionalDetails { get; private set; } = string.Empty;
        public string FormattedReason { get; private set; } = string.Empty;

        private static readonly string[] PredefinedReasons = new string[]
        {
            "DSC / USB Token సమస్య (Watchdata / ProxKey / ePass not detected)",
            "UBD పోర్టల్ Edge IE Mode సరిగా ఓపెన్ అవ్వడం లేదు (IE Mode / Portal Issue)",
            "ActiveX / Digital Signature సంతకం (Sign) అవ్వడం లేదు (Signing Error)",
            "అప్లికేషన్ ఓపెన్ అవ్వడం లేదు లేదా క్రాష్ అవుతుంది (App Crash / Error)",
            "కంప్యూటర్ ఫార్మాట్ / Windows రీ-ఇన్‌స్టాల్ చేస్తున్నాము (PC Format / OS Reinstall)",
            "కొత్త వెర్షన్ రీ-ఇన్‌స్టాల్ / అప్‌గ్రేడ్ చేస్తున్నాము (Reinstalling / Upgrading App)",
            "ఆఫీస్ ట్రాన్స్‌ఫర్ / కంప్యూటర్ మార్పు (Office Transfer / PC Changed)",
            "ప్రస్తుతం UBD పని అవసరం లేదు (No Longer Needed)",
            "సిస్టమ్ స్లో అవుతుంది / Antivirus బ్లాక్ చేస్తుంది (Slow PC / Antivirus Block)",
            "ఇతర కారణం (Other Reason — దయచేసి క్రింద వివరంగా రాయండి)"
        };

        private const int OtherReasonIndex = 9;
        private const int MinOtherChars = 10;

        public UninstallReasonDialog()
        {
            InitializeUi();
        }

        private void InitializeUi()
        {
            this.Text = "E-Vedhika UBD Tool — Mandatory Uninstall Reason (తప్పనిసరి)";
            this.Size = new Size(600, 610);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.FormBorderStyle = FormBorderStyle.FixedDialog;
            this.MaximizeBox = false;
            this.MinimizeBox = false;
            this.TopMost = true;
            this.BackColor = Color.FromArgb(15, 23, 42);
            this.ForeColor = Color.White;
            this.Font = new Font("Segoe UI", 9.5F, FontStyle.Regular);

            // Top Warning Banner
            var headerPanel = new Panel
            {
                Dock = DockStyle.Top,
                Height = 82,
                BackColor = Color.FromArgb(136, 19, 55),
                Padding = new Padding(16, 12, 16, 10)
            };

            var lblTitle = new Label
            {
                Text = "⚠ UNINSTALL REASON MANDATORY (కారణం తప్పనిసరి)",
                Font = new Font("Segoe UI", 12F, FontStyle.Bold),
                ForeColor = Color.White,
                AutoSize = true,
                Location = new Point(16, 12)
            };

            var lblSubtitle = new Label
            {
                Text = "అప్లికేషన్ Uninstall చేయాలంటే కారణం తప్పనిసరిగా ఎంచుకోవాలి లేదా రాయాలి.\nకారణం ఇవ్వకుండా E-Vedhika UBD Tool Uninstall అవ్వదు (Reason is sent to Admin Panel).",
                Font = new Font("Segoe UI", 8.75F, FontStyle.Regular),
                ForeColor = Color.FromArgb(254, 205, 211),
                AutoSize = true,
                Location = new Point(16, 40)
            };

            headerPanel.Controls.Add(lblTitle);
            headerPanel.Controls.Add(lblSubtitle);
            this.Controls.Add(headerPanel);

            // Reason Radio List Label
            var lblChoose = new Label
            {
                Text = "1. Uninstall చేయడానికి గల కారణం ఎంచుకోండి (Select Reason) *:",
                Font = new Font("Segoe UI", 9.5F, FontStyle.Bold),
                ForeColor = Color.FromArgb(251, 191, 36),
                AutoSize = true,
                Location = new Point(20, 94)
            };
            this.Controls.Add(lblChoose);

            // Scrollable Panel for all 10 options
            var reasonListPanel = new Panel
            {
                Location = new Point(20, 118),
                Size = new Size(544, 255),
                BackColor = Color.FromArgb(2, 6, 23),
                BorderStyle = BorderStyle.FixedSingle,
                AutoScroll = true
            };

            _reasonRadios = new RadioButton[PredefinedReasons.Length];
            int yPos = 8;
            for (int i = 0; i < PredefinedReasons.Length; i++)
            {
                var rb = new RadioButton
                {
                    Text = $"{i + 1}. {PredefinedReasons[i]}",
                    Location = new Point(10, yPos),
                    Size = new Size(505, 23),
                    ForeColor = Color.FromArgb(226, 232, 240),
                    BackColor = Color.Transparent,
                    Font = new Font("Segoe UI", 9F, FontStyle.Regular),
                    Cursor = Cursors.Hand
                };
                rb.CheckedChanged += OnInputChanged;
                _reasonRadios[i] = rb;
                reasonListPanel.Controls.Add(rb);
                yPos += 24;
            }
            this.Controls.Add(reasonListPanel);

            // Additional / Custom Details TextBox
            var lblDetails = new Label
            {
                Text = "2. అదనపు వివరాలు / సమస్య వివరించండి ('Other Reason' కు కనీసం 10 అక్షరాలు తప్పనిసరి):",
                Font = new Font("Segoe UI", 9F, FontStyle.Bold),
                ForeColor = Color.FromArgb(125, 211, 252),
                AutoSize = true,
                Location = new Point(20, 382)
            };
            this.Controls.Add(lblDetails);

            _txtCustomDetails = new TextBox
            {
                Multiline = true,
                ScrollBars = ScrollBars.Vertical,
                Location = new Point(20, 405),
                Size = new Size(544, 68),
                BackColor = Color.FromArgb(30, 41, 59),
                ForeColor = Color.White,
                BorderStyle = BorderStyle.FixedSingle,
                MaxLength = 350,
                Font = new Font("Segoe UI", 9.5F, FontStyle.Regular)
            };
            _txtCustomDetails.TextChanged += OnInputChanged;
            this.Controls.Add(_txtCustomDetails);

            // Validation Notice Label
            _lblValidation = new Label
            {
                Text = "🔒 దయచేసి పైన ఒక కారణం ఎంచుకోండి — అప్పుడే Uninstall బటన్ ఎనేబుల్ అవుతుంది.",
                Font = new Font("Segoe UI", 8.75F, FontStyle.Bold),
                ForeColor = Color.FromArgb(253, 164, 175),
                Location = new Point(20, 482),
                Size = new Size(544, 24)
            };
            this.Controls.Add(_lblValidation);

            // Bottom Action Buttons
            _btnCancelKeepApp = new Button
            {
                Text = "Cancel (అప్లికేషన్ ఉంచండి)",
                Location = new Point(20, 514),
                Size = new Size(215, 38),
                BackColor = Color.FromArgb(51, 65, 85),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9.5F, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            _btnCancelKeepApp.FlatAppearance.BorderColor = Color.FromArgb(100, 116, 139);
            _btnCancelKeepApp.Click += (s, e) =>
            {
                this.DialogResult = DialogResult.Cancel;
                this.Close();
            };

            _btnConfirmUninstall = new Button
            {
                Text = "Confirm & Proceed Uninstall",
                Location = new Point(256, 514),
                Size = new Size(308, 38),
                BackColor = Color.FromArgb(71, 85, 105),
                ForeColor = Color.LightGray,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9.5F, FontStyle.Bold),
                Enabled = false,
                Cursor = Cursors.Hand
            };
            _btnConfirmUninstall.FlatAppearance.BorderColor = Color.FromArgb(225, 29, 72);
            _btnConfirmUninstall.Click += OnConfirmUninstallClick;

            this.Controls.Add(_btnCancelKeepApp);
            this.Controls.Add(_btnConfirmUninstall);
            this.CancelButton = _btnCancelKeepApp;
        }

        private int GetSelectedReasonIndex()
        {
            for (int i = 0; i < _reasonRadios.Length; i++)
            {
                if (_reasonRadios[i].Checked) return i;
            }
            return -1;
        }

        private void OnInputChanged(object sender, EventArgs e)
        {
            ValidateReasonState();
        }

        private bool ValidateReasonState()
        {
            int idx = GetSelectedReasonIndex();
            string details = (_txtCustomDetails.Text ?? string.Empty).Trim();

            if (idx < 0)
            {
                _btnConfirmUninstall.Enabled = false;
                _btnConfirmUninstall.BackColor = Color.FromArgb(71, 85, 105);
                _btnConfirmUninstall.ForeColor = Color.LightGray;
                _lblValidation.Text = "🔒 దయచేసి పైన ఒక కారణం ఎంచుకోండి — కారణం లేకుండా Uninstall అవ్వదు.";
                _lblValidation.ForeColor = Color.FromArgb(253, 164, 175);
                return false;
            }

            if (idx == OtherReasonIndex && details.Length < MinOtherChars)
            {
                int remaining = MinOtherChars - details.Length;
                _btnConfirmUninstall.Enabled = false;
                _btnConfirmUninstall.BackColor = Color.FromArgb(71, 85, 105);
                _btnConfirmUninstall.ForeColor = Color.LightGray;
                _lblValidation.Text = $"⚠ 'Other Reason' కోసం కనీసం {MinOtherChars} అక్షరాలు రాయండి (ఇంకా {remaining} అక్షరాలు అవసరం).";
                _lblValidation.ForeColor = Color.FromArgb(251, 191, 36);
                return false;
            }

            _btnConfirmUninstall.Enabled = true;
            _btnConfirmUninstall.BackColor = Color.FromArgb(225, 29, 72);
            _btnConfirmUninstall.ForeColor = Color.White;
            _lblValidation.Text = "✅ కారణం నమోదైంది — ఇప్పుడు 'Confirm & Proceed Uninstall' క్లిక్ చేయవచ్చు.";
            _lblValidation.ForeColor = Color.FromArgb(110, 231, 183);
            return true;
        }

        private void OnConfirmUninstallClick(object sender, EventArgs e)
        {
            if (!ValidateReasonState())
            {
                MessageBox.Show(
                    "కారణం నమోదు చేయకుండా అప్లికేషన్ Uninstall అవ్వదు!\nPlease select or enter a valid uninstall reason.",
                    "Uninstall Blocked — Reason Required",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning);
                return;
            }

            int idx = GetSelectedReasonIndex();
            string category = PredefinedReasons[idx];
            string details = (_txtCustomDetails.Text ?? string.Empty).Trim().Replace("\r", " ").Replace("\n", " ");

            SelectedCategory = category;
            AdditionalDetails = details;
            FormattedReason = string.IsNullOrWhiteSpace(details)
                ? category
                : $"{category} | Note: {details}";

            if (FormattedReason.Length > 450)
            {
                FormattedReason = FormattedReason.Substring(0, 450);
            }

            this.DialogResult = DialogResult.OK;
            this.Close();
        }

        /// <summary>
        /// Prompts the user with a strict mandatory dialog before allowing uninstallation.
        /// Returns true ONLY when a valid reason is captured; returns false to ABORT uninstall.
        /// </summary>
        public static bool PromptForMandatoryReason(out string formattedReason)
        {
            formattedReason = string.Empty;
            try
            {
                using (var dlg = new UninstallReasonDialog())
                {
                    if (dlg.ShowDialog() == DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.FormattedReason))
                    {
                        formattedReason = dlg.FormattedReason.Trim();
                        return true;
                    }
                }
            }
            catch
            {
                // Fail-closed: never allow uninstallation if mandatory reason capture fails
            }
            return false;
        }
    }
}
