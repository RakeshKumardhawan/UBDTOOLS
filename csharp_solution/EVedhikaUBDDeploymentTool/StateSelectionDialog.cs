using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Win32;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool
{
    public class StateSelectionDialog : Form
    {
        public string SelectedState { get; private set; } = "";
        public string SelectedDistrict { get; private set; } = "";
        public string SelectedMandalName { get; private set; } = "";
        public string SelectedUserName { get; private set; } = "";
        public string SelectedWhatsAppNumber { get; private set; } = "";
        public string SelectedDesignation { get; private set; } = "";
        public string SelectedService { get; private set; } = "UBD ONLY";

        // Panels for 2-step navigation
        private Panel pnlStep1;
        private Panel pnlStep2;

        // Step 1 Controls
        private RadioButton rbUbdOnly;
        private RadioButton rbPfmsOnly;
        private Panel cardUbdOnly;
        private Panel cardPfms;
        private Button btnNextToStep2;

        // Step 2 Controls
        private Label lblStep2ServiceBadge;
        private ComboBox cboState;
        private ComboBox cboDistrict;
        private ComboBox cboMandal;
        private Label lblUserName;
        private TextBox txtUserName;
        private TextBox txtWhatsApp;
        private ComboBox cboDesignation;
        private Label lblDesignationOther;
        private TextBox txtDesignationOther;
        private Button btnBackToStep1;
        private Button btnContinue;

        private static readonly string[] TelanganaDistricts = new string[]
        {
            "Mancherial", "Khammam", "Suryapet", "Nalgonda", "Warangal", "Hanumakonda",
            "Karimnagar", "Nizamabad", "Adilabad", "Bhadradri Kothagudem", "Jagtial",
            "Jangaon", "Jayashankar Bhupalpally", "Jogulamba Gadwal", "Kamareddy",
            "Kumuram Bheem Asifabad", "Mahabubabad", "Mahabubnagar", "Medak",
            "Medchal-Malkajgiri", "Mulugu", "Nagarkurnool", "Narayanpet", "Nirmal",
            "Peddapalli", "Rajanna Sircilla", "Rangareddy", "Sangareddy", "Siddipet",
            "Vikarabad", "Wanaparthy", "Yadadri Bhuvanagiri", "Hyderabad"
        };

        private static readonly string[] AndhraDistricts = new string[]
        {
            "Visakhapatnam", "NTR Vijayawada", "Guntur", "YSR Kadapa", "Kurnool",
            "Anantapuramu", "Chittoor", "Tirupati", "SPSR Nellore", "Prakasam",
            "Kakinada", "East Godavari", "West Godavari", "Eluru", "Krishna",
            "Srikakulam", "Vizianagaram", "Bapatla", "Palnadu", "Nandyal",
            "Sri Sathya Sai", "Annamayya", "Konaseema", "Anakapalli",
            "Alluri Sitharama Raju", "Parvathipuram Manyam"
        };

        public StateSelectionDialog()
        {
            InitializeComponent();
            ShowStep1();
        }

        private void InitializeComponent()
        {
            this.Text = "E-Vedhika UBD Tool - Initial Setup Wizard";
            this.ClientSize = new Size(540, 620);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.FormBorderStyle = FormBorderStyle.FixedDialog;
            this.MaximizeBox = false;
            this.MinimizeBox = false;
            this.AutoScaleMode = AutoScaleMode.Font;
            this.BackColor = Color.FromArgb(15, 23, 42); // #0F172A
            this.ForeColor = Color.White;

            BuildStep1Panel();
            BuildStep2Panel();

            this.Controls.Add(pnlStep1);
            this.Controls.Add(pnlStep2);
        }

        #region Step 1: Service Selection Screen (First Screen)
        private void BuildStep1Panel()
        {
            pnlStep1 = new Panel();
            pnlStep1.Bounds = new Rectangle(0, 0, 540, 620);
            pnlStep1.BackColor = Color.FromArgb(15, 23, 42);

            // Step Indicator Badge
            Label lblStepBadge = new Label();
            lblStepBadge.Text = "STEP 1 OF 2: SELECT REQUIRED SERVICE";
            lblStepBadge.Font = new Font("Segoe UI", 8F, FontStyle.Bold);
            lblStepBadge.ForeColor = Color.FromArgb(56, 189, 248); // Cyan
            lblStepBadge.BackColor = Color.FromArgb(30, 41, 59);
            lblStepBadge.TextAlign = ContentAlignment.MiddleCenter;
            lblStepBadge.Bounds = new Rectangle(145, 12, 250, 22);
            pnlStep1.Controls.Add(lblStepBadge);

            // Header
            Label lblHeader = new Label();
            lblHeader.Text = "E-Vedhika UBD Deployment Tool";
            lblHeader.Font = new Font("Segoe UI", 13.5F, FontStyle.Bold);
            lblHeader.ForeColor = Color.White;
            lblHeader.TextAlign = ContentAlignment.MiddleCenter;
            lblHeader.Bounds = new Rectangle(16, 38, 508, 28);
            pnlStep1.Controls.Add(lblHeader);

            // Subtitle
            Label lblSub = new Label();
            lblSub.Text = "Please choose the government portal service you need to configure for your office:";
            lblSub.Font = new Font("Segoe UI", 9F, FontStyle.Regular);
            lblSub.ForeColor = Color.FromArgb(148, 163, 184); // Slate 400
            lblSub.TextAlign = ContentAlignment.MiddleCenter;
            lblSub.Bounds = new Rectangle(16, 68, 508, 22);
            pnlStep1.Controls.Add(lblSub);

            int cardY = 104;
            int cardW = 492;

            // Card 1: UBD ONLY (Strict Birth & Death / Edge IE Mode Workflow)
            cardUbdOnly = new Panel();
            cardUbdOnly.Bounds = new Rectangle(24, cardY, cardW, 152);
            cardUbdOnly.BackColor = Color.FromArgb(30, 58, 88); // Slate/Sky Active
            cardUbdOnly.Cursor = Cursors.Hand;
            cardUbdOnly.Click += (s, e) => SelectService("UBD ONLY");

            rbUbdOnly = new RadioButton();
            rbUbdOnly.Text = "  1. UBD ONLY (Birth & Death - Telangana / AP Portal)";
            rbUbdOnly.Font = new Font("Segoe UI", 10.5F, FontStyle.Bold);
            rbUbdOnly.ForeColor = Color.FromArgb(56, 189, 248);
            rbUbdOnly.Bounds = new Rectangle(14, 14, 464, 28);
            rbUbdOnly.Checked = true;
            rbUbdOnly.CheckedChanged += (s, e) => { if (rbUbdOnly.Checked) SelectService("UBD ONLY"); };
            cardUbdOnly.Controls.Add(rbUbdOnly);

            Label lblUbdBadge = new Label();
            lblUbdBadge.Text = "[ 17-STEP DEDICATED UBD WORKFLOW — EDGE IE MODE + ACTIVEX ]";
            lblUbdBadge.Font = new Font("Segoe UI", 7.8F, FontStyle.Bold);
            lblUbdBadge.ForeColor = Color.FromArgb(52, 211, 153); // Emerald
            lblUbdBadge.Bounds = new Rectangle(36, 46, 440, 20);
            lblUbdBadge.Click += (s, e) => SelectService("UBD ONLY");
            cardUbdOnly.Controls.Add(lblUbdBadge);

            Label lblUbdDesc = new Label();
            lblUbdDesc.Text = "Strictly for UBD (ubd.telangana.gov.in / ubd.ap.gov.in) Only:\nEdge IE Mode (sites.xml), ActiveX / DigiSignHelper, .NET 3.5 & Dual-FIPS.\n(Completely separate from eGramSwaraj DSK Setup — zero cross-changes.)";
            lblUbdDesc.Font = new Font("Segoe UI", 8.6F, FontStyle.Regular);
            lblUbdDesc.ForeColor = Color.FromArgb(203, 213, 225);
            lblUbdDesc.Bounds = new Rectangle(36, 70, 444, 68);
            lblUbdDesc.Click += (s, e) => SelectService("UBD ONLY");
            cardUbdOnly.Controls.Add(lblUbdDesc);

            pnlStep1.Controls.Add(cardUbdOnly);
            cardY += 168;

            // Card 2: eGramSwaraj DSK Setup (Strict Modern Browser + Java 8 + DSCSigner Workflow)
            cardPfms = new Panel();
            cardPfms.Bounds = new Rectangle(24, cardY, cardW, 152);
            cardPfms.BackColor = Color.FromArgb(30, 41, 59);
            cardPfms.Cursor = Cursors.Hand;
            cardPfms.Click += (s, e) => SelectService("PFMS ONLY");

            rbPfmsOnly = new RadioButton();
            rbPfmsOnly.Text = "  2. eGramSwaraj DSK Setup (GP / Mandal Portal)";
            rbPfmsOnly.Font = new Font("Segoe UI", 10.5F, FontStyle.Bold);
            rbPfmsOnly.ForeColor = Color.White;
            rbPfmsOnly.Checked = false;
            rbPfmsOnly.Bounds = new Rectangle(14, 14, 464, 28);
            rbPfmsOnly.Cursor = Cursors.Hand;
            rbPfmsOnly.Click += (s, e) => SelectService("PFMS ONLY");
            cardPfms.Controls.Add(rbPfmsOnly);

            Label lblPfmsBadge = new Label();
            lblPfmsBadge.Text = "[ 3-STEP eGramSwaraj DSK WORKFLOW — PURE ESSENTIALS ONLY ]";
            lblPfmsBadge.Font = new Font("Segoe UI", 7.8F, FontStyle.Bold);
            lblPfmsBadge.ForeColor = Color.FromArgb(56, 189, 248);
            lblPfmsBadge.Bounds = new Rectangle(36, 46, 440, 20);
            lblPfmsBadge.Click += (s, e) => SelectService("PFMS ONLY");
            cardPfms.Controls.Add(lblPfmsBadge);

            Label lblPfmsDesc = new Label();
            lblPfmsDesc.Text = "Strictly 3 Components for eGramSwaraj DSK:\n1. NIC DSign (DSCSigner / NICDSign Localhost Service)\n2. DSK Driver (Token Drivers & SmartCard Service)\n3. Java (jdk-8u191 / JRE 8 Runtime)";
            lblPfmsDesc.Font = new Font("Segoe UI", 8.6F, FontStyle.Regular);
            lblPfmsDesc.ForeColor = Color.FromArgb(148, 163, 184);
            lblPfmsDesc.Bounds = new Rectangle(36, 70, 444, 68);
            lblPfmsDesc.Click += (s, e) => SelectService("PFMS ONLY");
            cardPfms.Controls.Add(lblPfmsDesc);

            pnlStep1.Controls.Add(cardPfms);
            cardY += 168;

            Label lblSeparationNote = new Label();
            lblSeparationNote.Text = "Note: UBD and eGramSwaraj DSK Setup are completely separate workflows. Choosing one\nnever mixes or modifies settings required for the other (you can switch anytime inside).";
            lblSeparationNote.Font = new Font("Segoe UI", 8.2F, FontStyle.Italic);
            lblSeparationNote.ForeColor = Color.FromArgb(251, 191, 36);
            lblSeparationNote.TextAlign = ContentAlignment.MiddleCenter;
            lblSeparationNote.Bounds = new Rectangle(24, cardY, cardW, 38);
            pnlStep1.Controls.Add(lblSeparationNote);
            cardY += 50;

            // Next Button
            btnNextToStep2 = new Button();
            btnNextToStep2.Text = "Next: Operator Registration  ->";
            btnNextToStep2.Font = new Font("Segoe UI", 10.5F, FontStyle.Bold);
            btnNextToStep2.BackColor = Color.FromArgb(16, 185, 129); // Emerald
            btnNextToStep2.ForeColor = Color.White;
            btnNextToStep2.FlatStyle = FlatStyle.Flat;
            btnNextToStep2.FlatAppearance.BorderSize = 0;
            btnNextToStep2.Bounds = new Rectangle(110, cardY, 320, 44);
            btnNextToStep2.Cursor = Cursors.Hand;
            btnNextToStep2.Click += (s, e) => GoToStep2();
            pnlStep1.Controls.Add(btnNextToStep2);
        }

        private void SelectService(string serviceName)
        {
            if (serviceName == "PFMS ONLY")
            {
                SelectedService = "PFMS ONLY";
                rbUbdOnly.Checked = false;
                if (rbPfmsOnly != null) rbPfmsOnly.Checked = true;
                cardUbdOnly.BackColor = Color.FromArgb(30, 41, 59);
                cardPfms.BackColor = Color.FromArgb(30, 58, 88);
            }
            else
            {
                SelectedService = "UBD ONLY";
                rbUbdOnly.Checked = true;
                if (rbPfmsOnly != null) rbPfmsOnly.Checked = false;
                cardUbdOnly.BackColor = Color.FromArgb(30, 58, 88);
                cardPfms.BackColor = Color.FromArgb(30, 41, 59);
            }
        }

        private void GoToStep2()
        {
            lblStep2ServiceBadge.Text = $"Selected Service: {SelectedService}";
            pnlStep1.Visible = false;
            pnlStep2.Visible = true;
            cboState.Focus();
        }
        #endregion

        #region Step 2: Office & Operator Registration Screen
        private void BuildStep2Panel()
        {
            pnlStep2 = new Panel();
            pnlStep2.Bounds = new Rectangle(0, 0, 540, 620);
            pnlStep2.BackColor = Color.FromArgb(15, 23, 42);
            pnlStep2.Visible = false;

            // Step Indicator Badge
            Label lblStepBadge = new Label();
            lblStepBadge.Text = "STEP 2 OF 2: OFFICE & OPERATOR DETAILS";
            lblStepBadge.Font = new Font("Segoe UI", 8F, FontStyle.Bold);
            lblStepBadge.ForeColor = Color.FromArgb(52, 211, 153); // Emerald
            lblStepBadge.BackColor = Color.FromArgb(30, 41, 59);
            lblStepBadge.TextAlign = ContentAlignment.MiddleCenter;
            lblStepBadge.Bounds = new Rectangle(130, 10, 280, 22);
            pnlStep2.Controls.Add(lblStepBadge);

            // Header
            Label lblHeader = new Label();
            lblHeader.Text = "Office & Operator Registration";
            lblHeader.Font = new Font("Segoe UI", 13.5F, FontStyle.Bold);
            lblHeader.ForeColor = Color.White;
            lblHeader.TextAlign = ContentAlignment.MiddleCenter;
            lblHeader.Bounds = new Rectangle(16, 34, 508, 26);
            pnlStep2.Controls.Add(lblHeader);

            // Active Service Subtitle
            lblStep2ServiceBadge = new Label();
            lblStep2ServiceBadge.Text = "Selected Service: UBD ONLY";
            lblStep2ServiceBadge.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            lblStep2ServiceBadge.ForeColor = Color.FromArgb(56, 189, 248);
            lblStep2ServiceBadge.TextAlign = ContentAlignment.MiddleCenter;
            lblStep2ServiceBadge.Bounds = new Rectangle(16, 62, 508, 20);
            pnlStep2.Controls.Add(lblStep2ServiceBadge);

            int yPos = 88;
            int rowH = 50;

            // 1. State
            Label lblState = new Label();
            lblState.Text = "1. Select State *:";
            lblState.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            lblState.ForeColor = Color.FromArgb(251, 191, 36);
            lblState.Bounds = new Rectangle(24, yPos, 492, 18);
            pnlStep2.Controls.Add(lblState);

            cboState = new ComboBox();
            cboState.DropDownStyle = ComboBoxStyle.DropDownList;
            cboState.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            cboState.BackColor = Color.FromArgb(30, 41, 59);
            cboState.ForeColor = Color.White;
            cboState.Bounds = new Rectangle(24, yPos + 20, 492, 26);
            cboState.Items.AddRange(new string[] { "-- Select Your State --", "Telangana", "Andhra Pradesh" });
            cboState.SelectedIndex = 0;
            cboState.SelectedIndexChanged += CboState_SelectedIndexChanged;
            pnlStep2.Controls.Add(cboState);

            yPos += rowH;

            // 2. District
            Label lblDistrict = new Label();
            lblDistrict.Text = "2. Select District *:";
            lblDistrict.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            lblDistrict.ForeColor = Color.FromArgb(251, 191, 36);
            lblDistrict.Bounds = new Rectangle(24, yPos, 492, 18);
            pnlStep2.Controls.Add(lblDistrict);

            cboDistrict = new ComboBox();
            cboDistrict.DropDownStyle = ComboBoxStyle.DropDownList;
            cboDistrict.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            cboDistrict.BackColor = Color.FromArgb(30, 41, 59);
            cboDistrict.ForeColor = Color.White;
            cboDistrict.Bounds = new Rectangle(24, yPos + 20, 492, 26);
            cboDistrict.Items.Add("-- Select State First --");
            cboDistrict.SelectedIndex = 0;
            cboDistrict.SelectedIndexChanged += CboDistrict_SelectedIndexChanged;
            pnlStep2.Controls.Add(cboDistrict);

            yPos += rowH;

            // 3. Mandal
            Label lblMandal = new Label();
            lblMandal.Text = "3. Select Mandal *:";
            lblMandal.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            lblMandal.ForeColor = Color.FromArgb(56, 189, 248);
            lblMandal.Bounds = new Rectangle(24, yPos, 492, 18);
            pnlStep2.Controls.Add(lblMandal);

            cboMandal = new ComboBox();
            cboMandal.DropDownStyle = ComboBoxStyle.DropDownList;
            cboMandal.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            cboMandal.BackColor = Color.FromArgb(30, 41, 59);
            cboMandal.ForeColor = Color.White;
            cboMandal.Bounds = new Rectangle(24, yPos + 20, 492, 26);
            cboMandal.Items.Add("-- Select District First --");
            cboMandal.SelectedIndex = 0;
            pnlStep2.Controls.Add(cboMandal);

            yPos += rowH;

            // 4. User Name (Dynamic based on Designation)
            lblUserName = new Label();
            lblUserName.Text = "4. Operator Name * (Enter Operator Full Name):";
            lblUserName.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            lblUserName.ForeColor = Color.White;
            lblUserName.Bounds = new Rectangle(24, yPos, 492, 18);
            pnlStep2.Controls.Add(lblUserName);

            txtUserName = new TextBox();
            txtUserName.Font = new Font("Segoe UI", 9F, FontStyle.Regular);
            txtUserName.BackColor = Color.FromArgb(30, 41, 59);
            txtUserName.ForeColor = Color.White;
            txtUserName.Bounds = new Rectangle(24, yPos + 20, 492, 24);
            pnlStep2.Controls.Add(txtUserName);

            yPos += rowH;

            // 5. WhatsApp Number
            Label lblWhatsApp = new Label();
            lblWhatsApp.Text = "5. WhatsApp Number * (10-digit mobile number):";
            lblWhatsApp.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            lblWhatsApp.ForeColor = Color.White;
            lblWhatsApp.Bounds = new Rectangle(24, yPos, 492, 18);
            pnlStep2.Controls.Add(lblWhatsApp);

            txtWhatsApp = new TextBox();
            txtWhatsApp.Font = new Font("Segoe UI", 9F, FontStyle.Regular);
            txtWhatsApp.BackColor = Color.FromArgb(30, 41, 59);
            txtWhatsApp.ForeColor = Color.White;
            txtWhatsApp.Bounds = new Rectangle(24, yPos + 20, 492, 24);
            pnlStep2.Controls.Add(txtWhatsApp);

            yPos += rowH;

            // 6. Designation
            Label lblDesignation = new Label();
            lblDesignation.Text = "6. Designation *:";
            lblDesignation.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            lblDesignation.ForeColor = Color.FromArgb(251, 191, 36);
            lblDesignation.Bounds = new Rectangle(24, yPos, 492, 18);
            pnlStep2.Controls.Add(lblDesignation);

            cboDesignation = new ComboBox();
            cboDesignation.DropDownStyle = ComboBoxStyle.DropDownList;
            cboDesignation.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            cboDesignation.BackColor = Color.FromArgb(30, 41, 59);
            cboDesignation.ForeColor = Color.White;
            cboDesignation.Bounds = new Rectangle(24, yPos + 20, 492, 26);
            cboDesignation.Items.AddRange(new object[] {
                "-- Select Designation --",
                "e-Panchayat Operator",
                "Panchayat Secretary",
                "Digital Assistant",
                "VRO / Revenue Staff",
                "Others (Please Specify)"
            });
            cboDesignation.SelectedIndex = 0;
            cboDesignation.SelectedIndexChanged += CboDesignation_SelectedIndexChanged;
            pnlStep2.Controls.Add(cboDesignation);

            yPos += rowH;

            // 6b. Others Designation field (Dynamic)
            lblDesignationOther = new Label();
            lblDesignationOther.Text = "Specify Designation / Who are you? *";
            lblDesignationOther.Font = new Font("Segoe UI", 8F, FontStyle.Bold);
            lblDesignationOther.ForeColor = Color.FromArgb(248, 113, 113);
            lblDesignationOther.Bounds = new Rectangle(24, yPos, 492, 16);
            lblDesignationOther.Visible = false;
            pnlStep2.Controls.Add(lblDesignationOther);

            txtDesignationOther = new TextBox();
            txtDesignationOther.Font = new Font("Segoe UI", 8.5F, FontStyle.Regular);
            txtDesignationOther.BackColor = Color.FromArgb(30, 41, 59);
            txtDesignationOther.ForeColor = Color.White;
            txtDesignationOther.Bounds = new Rectangle(24, yPos + 18, 492, 22);
            txtDesignationOther.Visible = false;
            pnlStep2.Controls.Add(txtDesignationOther);

            // Buttons: Back & Complete
            btnBackToStep1 = new Button();
            btnBackToStep1.Text = "<- Back to Services";
            btnBackToStep1.Font = new Font("Segoe UI", 9.5F, FontStyle.Bold);
            btnBackToStep1.BackColor = Color.FromArgb(51, 65, 85); // Slate 700
            btnBackToStep1.ForeColor = Color.White;
            btnBackToStep1.FlatStyle = FlatStyle.Flat;
            btnBackToStep1.FlatAppearance.BorderSize = 0;
            btnBackToStep1.Bounds = new Rectangle(24, 555, 170, 42);
            btnBackToStep1.Cursor = Cursors.Hand;
            btnBackToStep1.Click += (s, e) => ShowStep1();
            pnlStep2.Controls.Add(btnBackToStep1);

            btnContinue = new Button();
            btnContinue.Text = "Complete Setup & Launch Tool  ->";
            btnContinue.Font = new Font("Segoe UI", 10F, FontStyle.Bold);
            btnContinue.BackColor = Color.FromArgb(16, 185, 129); // Emerald
            btnContinue.ForeColor = Color.White;
            btnContinue.FlatStyle = FlatStyle.Flat;
            btnContinue.FlatAppearance.BorderSize = 0;
            btnContinue.Bounds = new Rectangle(204, 555, 312, 42);
            btnContinue.Cursor = Cursors.Hand;
            btnContinue.Click += BtnContinue_Click;
            pnlStep2.Controls.Add(btnContinue);
        }

        private void ShowStep1()
        {
            pnlStep2.Visible = false;
            pnlStep1.Visible = true;
        }

        private void CboState_SelectedIndexChanged(object sender, EventArgs e)
        {
            cboDistrict.Items.Clear();
            cboDistrict.Items.Add("-- Select Your District --");
            string selected = cboState.SelectedItem != null ? cboState.SelectedItem.ToString() : "";
            if (selected == "Telangana")
            {
                cboDistrict.Items.AddRange(TelanganaDistricts);
            }
            else if (selected == "Andhra Pradesh")
            {
                cboDistrict.Items.AddRange(AndhraDistricts);
            }
            if (cboDistrict.Items.Count > 0)
            {
                cboDistrict.SelectedIndex = 0;
            }

            cboMandal.Items.Clear();
            cboMandal.Items.Add("-- Select District First --");
            cboMandal.SelectedIndex = 0;
        }

        private void CboDistrict_SelectedIndexChanged(object sender, EventArgs e)
        {
            cboMandal.Items.Clear();
            string dist = cboDistrict.SelectedItem != null ? cboDistrict.SelectedItem.ToString() : "";
            if (!string.IsNullOrEmpty(dist) && !dist.StartsWith("--"))
            {
                cboMandal.Items.Add("-- Select Your Mandal --");
                string[] mandals = MandalCatalog.GetMandalsForDistrict(dist);
                if (mandals != null && mandals.Length > 0)
                {
                    cboMandal.Items.AddRange(mandals);
                }
                cboMandal.SelectedIndex = 0;
            }
            else
            {
                cboMandal.Items.Add("-- Select District First --");
                cboMandal.SelectedIndex = 0;
            }
        }

        private void CboDesignation_SelectedIndexChanged(object sender, EventArgs e)
        {
            string sel = cboDesignation.SelectedItem != null ? cboDesignation.SelectedItem.ToString() : "";
            
            // Dynamic field 4 label based on Designation
            if (sel.Contains("Secretary"))
            {
                lblUserName.Text = "4. Panchayat Secretary (PS) Name * (Enter PS Full Name):";
            }
            else if (sel.Contains("Operator"))
            {
                lblUserName.Text = "4. Operator Name * (Enter Operator Full Name):";
            }
            else if (sel.Contains("Digital Assistant"))
            {
                lblUserName.Text = "4. Digital Assistant Name * (Enter Full Name):";
            }
            else if (sel.Contains("VRO") || sel.Contains("Revenue"))
            {
                lblUserName.Text = "4. VRO / Revenue Staff Name * (Enter Full Name):";
            }
            else
            {
                lblUserName.Text = "4. User Name * (Enter your full name):";
            }

            bool isOthers = sel.Contains("Others");
            if (isOthers)
            {
                lblDesignationOther.Visible = true;
                txtDesignationOther.Visible = true;
            }
            else
            {
                lblDesignationOther.Visible = false;
                txtDesignationOther.Visible = false;
                txtDesignationOther.Text = "";
            }
        }

        private void BtnContinue_Click(object sender, EventArgs e)
        {
            // Validation: All fields mandatory
            if (cboState.SelectedIndex <= 0 || cboState.SelectedItem == null || cboState.SelectedItem.ToString().StartsWith("--"))
            {
                MessageBox.Show("Please select your State.", "State Required", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                cboState.DroppedDown = true;
                return;
            }

            if (cboDistrict.SelectedIndex <= 0 || cboDistrict.SelectedItem == null || cboDistrict.SelectedItem.ToString().StartsWith("--"))
            {
                MessageBox.Show("Please select your District.", "District Required", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                cboDistrict.DroppedDown = true;
                return;
            }

            if (cboMandal.SelectedIndex <= 0 || cboMandal.SelectedItem == null || cboMandal.SelectedItem.ToString().StartsWith("--"))
            {
                MessageBox.Show("Please select your Mandal.", "Mandal Required", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                cboMandal.DroppedDown = true;
                return;
            }

            string mandal = cboMandal.SelectedItem.ToString().Trim();

            string userName = txtUserName.Text.Trim();
            if (string.IsNullOrEmpty(userName))
            {
                MessageBox.Show("Please enter your User Name.", "User Name Required", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                txtUserName.Focus();
                return;
            }

            string whatsapp = txtWhatsApp.Text.Trim();
            if (string.IsNullOrEmpty(whatsapp) || whatsapp.Length < 10)
            {
                MessageBox.Show("Please enter a valid 10-digit WhatsApp Number.", "WhatsApp Number Required", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                txtWhatsApp.Focus();
                return;
            }

            if (cboDesignation.SelectedIndex <= 0 || cboDesignation.SelectedItem == null)
            {
                MessageBox.Show("Please select your Designation.", "Designation Required", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                cboDesignation.DroppedDown = true;
                return;
            }

            string designation = cboDesignation.SelectedItem.ToString();
            if (designation.Contains("Others"))
            {
                string otherDesig = txtDesignationOther.Text.Trim();
                if (string.IsNullOrEmpty(otherDesig))
                {
                    MessageBox.Show("Please specify your designation in the text box ('Specify Designation / Who are you?').", "Designation Details Required", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    txtDesignationOther.Focus();
                    return;
                }
                designation = otherDesig;
            }

            SelectedState = cboState.SelectedItem.ToString();
            SelectedDistrict = cboDistrict.SelectedItem.ToString();
            SelectedMandalName = mandal;
            SelectedUserName = userName;
            SelectedWhatsAppNumber = whatsapp;
            SelectedDesignation = designation;

            // Save office profile and operator details
            string officeName = $"{mandal} Mandal ({SelectedService})";
            SystemInfoHelper.SaveConfiguredServiceMode(SelectedService);
            SystemInfoHelper.SaveConfiguredOfficeProfile(SelectedState, SelectedDistrict, officeName, userName, SelectedMandalName);

            this.DialogResult = DialogResult.OK;
            this.Close();
        }
        #endregion
    }
}
