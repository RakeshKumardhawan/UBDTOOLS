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
        public string SelectedService { get; private set; } = "";

        private ComboBox cboState;
        private ComboBox cboDistrict;
        private ComboBox cboMandal;
        private TextBox txtUserName;
        private TextBox txtWhatsApp;
        private ComboBox cboDesignation;
        private Label lblDesignationOther;
        private TextBox txtDesignationOther;
        private ComboBox cboService;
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
            LoadCleanEmptyState();
        }

        private void InitializeComponent()
        {
            this.Text = "E-Vedhika UBD Tool - Initial Setup & Operator Registration";
            this.ClientSize = new Size(540, 720);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.FormBorderStyle = FormBorderStyle.FixedDialog;
            this.MaximizeBox = false;
            this.MinimizeBox = false;
            this.AutoScaleMode = AutoScaleMode.Font;
            this.BackColor = Color.FromArgb(15, 23, 42);
            this.ForeColor = Color.White;

            Label lblHeader = new Label();
            lblHeader.Text = "E-Vedhika UBD Deployment Tool";
            lblHeader.Font = new Font("Segoe UI", 13.5F, FontStyle.Bold);
            lblHeader.ForeColor = Color.FromArgb(56, 189, 248);
            lblHeader.AutoSize = false;
            lblHeader.TextAlign = ContentAlignment.MiddleCenter;
            lblHeader.Bounds = new Rectangle(16, 10, 508, 28);
            this.Controls.Add(lblHeader);

            Label lblSub = new Label();
            lblSub.Text = "Initial Setup Screen: Please provide State, District, Mandal, User Details, Designation & Service.";
            lblSub.Font = new Font("Segoe UI", 8.5F, FontStyle.Regular);
            lblSub.ForeColor = Color.FromArgb(203, 213, 225);
            lblSub.AutoSize = false;
            lblSub.TextAlign = ContentAlignment.MiddleCenter;
            lblSub.Bounds = new Rectangle(16, 38, 508, 30);
            this.Controls.Add(lblSub);

            int yPos = 74;
            int rowH = 54;

            // 1. State
            Label lblState = new Label();
            lblState.Text = "1. Select State *:";
            lblState.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            lblState.ForeColor = Color.FromArgb(251, 191, 36);
            lblState.Bounds = new Rectangle(24, yPos, 492, 20);
            this.Controls.Add(lblState);

            cboState = new ComboBox();
            cboState.DropDownStyle = ComboBoxStyle.DropDownList;
            cboState.Font = new Font("Segoe UI", 9.5F, FontStyle.Bold);
            cboState.BackColor = Color.FromArgb(30, 41, 59);
            cboState.ForeColor = Color.White;
            cboState.Bounds = new Rectangle(24, yPos + 22, 492, 26);
            cboState.Items.AddRange(new string[] { "-- Select Your State --", "Telangana", "Andhra Pradesh" });
            cboState.SelectedIndex = 0;
            cboState.SelectedIndexChanged += CboState_SelectedIndexChanged;
            this.Controls.Add(cboState);

            yPos += rowH;

            // 2. District
            Label lblDistrict = new Label();
            lblDistrict.Text = "2. Select District *:";
            lblDistrict.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            lblDistrict.ForeColor = Color.FromArgb(251, 191, 36);
            lblDistrict.Bounds = new Rectangle(24, yPos, 492, 20);
            this.Controls.Add(lblDistrict);

            cboDistrict = new ComboBox();
            cboDistrict.DropDownStyle = ComboBoxStyle.DropDownList;
            cboDistrict.Font = new Font("Segoe UI", 9.5F, FontStyle.Bold);
            cboDistrict.BackColor = Color.FromArgb(30, 41, 59);
            cboDistrict.ForeColor = Color.White;
            cboDistrict.Bounds = new Rectangle(24, yPos + 22, 492, 26);
            cboDistrict.Items.Add("-- Select District First --");
            cboDistrict.SelectedIndex = 0;
            this.Controls.Add(cboDistrict);

            yPos += rowH;

            // 3. Mandal
            Label lblMandal = new Label();
            lblMandal.Text = "3. Select / Enter Mandal Name *:";
            lblMandal.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            lblMandal.ForeColor = Color.FromArgb(56, 189, 248);
            lblMandal.Bounds = new Rectangle(24, yPos, 492, 20);
            this.Controls.Add(lblMandal);

            cboMandal = new ComboBox();
            cboMandal.DropDownStyle = ComboBoxStyle.DropDown;
            cboMandal.Font = new Font("Segoe UI", 9.5F, FontStyle.Regular);
            cboMandal.BackColor = Color.FromArgb(30, 41, 59);
            cboMandal.ForeColor = Color.White;
            cboMandal.Bounds = new Rectangle(24, yPos + 22, 492, 26);
            this.Controls.Add(cboMandal);

            yPos += rowH;

            // 4. User Name
            Label lblUserName = new Label();
            lblUserName.Text = "4. User Name * (Enter your full name):";
            lblUserName.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            lblUserName.ForeColor = Color.White;
            lblUserName.Bounds = new Rectangle(24, yPos, 492, 20);
            this.Controls.Add(lblUserName);

            txtUserName = new TextBox();
            txtUserName.Font = new Font("Segoe UI", 9.5F, FontStyle.Regular);
            txtUserName.BackColor = Color.FromArgb(30, 41, 59);
            txtUserName.ForeColor = Color.White;
            txtUserName.Bounds = new Rectangle(24, yPos + 22, 492, 26);
            txtUserName.Text = "";
            this.Controls.Add(txtUserName);

            yPos += rowH;

            // 5. WhatsApp Number
            Label lblWhatsApp = new Label();
            lblWhatsApp.Text = "5. WhatsApp Number * (10-digit mobile number):";
            lblWhatsApp.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            lblWhatsApp.ForeColor = Color.White;
            lblWhatsApp.Bounds = new Rectangle(24, yPos, 492, 20);
            this.Controls.Add(lblWhatsApp);

            txtWhatsApp = new TextBox();
            txtWhatsApp.Font = new Font("Segoe UI", 9.5F, FontStyle.Regular);
            txtWhatsApp.BackColor = Color.FromArgb(30, 41, 59);
            txtWhatsApp.ForeColor = Color.White;
            txtWhatsApp.Bounds = new Rectangle(24, yPos + 22, 492, 26);
            txtWhatsApp.Text = "";
            this.Controls.Add(txtWhatsApp);

            yPos += rowH;

            // 6. Designation Dropdown
            Label lblDesignation = new Label();
            lblDesignation.Text = "6. Designation *:";
            lblDesignation.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            lblDesignation.ForeColor = Color.FromArgb(251, 191, 36);
            lblDesignation.Bounds = new Rectangle(24, yPos, 492, 20);
            this.Controls.Add(lblDesignation);

            cboDesignation = new ComboBox();
            cboDesignation.DropDownStyle = ComboBoxStyle.DropDownList;
            cboDesignation.Font = new Font("Segoe UI", 9.5F, FontStyle.Bold);
            cboDesignation.BackColor = Color.FromArgb(30, 41, 59);
            cboDesignation.ForeColor = Color.White;
            cboDesignation.Bounds = new Rectangle(24, yPos + 22, 492, 26);
            cboDesignation.Items.AddRange(new object[] {
                "-- Select Designation --",
                "e-Panchayat Operator (ఈ-పంచాయతీ ఆపరేటర్)",
                "Panchayat Secretary (పంచాయతీ కార్యదర్శి)",
                "Others (ఇతరులు)"
            });
            cboDesignation.SelectedIndex = 0;
            cboDesignation.SelectedIndexChanged += CboDesignation_SelectedIndexChanged;
            this.Controls.Add(cboDesignation);

            yPos += rowH;

            // 6b. Others Designation TextBox (Hidden by default)
            lblDesignationOther = new Label();
            lblDesignationOther.Text = "Specify Designation / Who are you? *";
            lblDesignationOther.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            lblDesignationOther.ForeColor = Color.FromArgb(248, 113, 113);
            lblDesignationOther.Bounds = new Rectangle(24, yPos, 492, 20);
            lblDesignationOther.Visible = false;
            this.Controls.Add(lblDesignationOther);

            txtDesignationOther = new TextBox();
            txtDesignationOther.Font = new Font("Segoe UI", 9.5F, FontStyle.Regular);
            txtDesignationOther.BackColor = Color.FromArgb(30, 41, 59);
            txtDesignationOther.ForeColor = Color.White;
            txtDesignationOther.Bounds = new Rectangle(24, yPos + 22, 492, 26);
            txtDesignationOther.Text = "";
            txtDesignationOther.Visible = false;
            this.Controls.Add(txtDesignationOther);

            int serviceY = yPos; // will adjust if Others is visible

            // 7. Service Dropdown
            Label lblService = new Label();
            lblService.Text = "7. Select Service *:";
            lblService.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            lblService.ForeColor = Color.FromArgb(56, 189, 248);
            lblService.Bounds = new Rectangle(24, 592, 492, 20);
            this.Controls.Add(lblService);

            cboService = new ComboBox();
            cboService.DropDownStyle = ComboBoxStyle.DropDownList;
            cboService.Font = new Font("Segoe UI", 9.5F, FontStyle.Bold);
            cboService.BackColor = Color.FromArgb(30, 41, 59);
            cboService.ForeColor = Color.White;
            cboService.Bounds = new Rectangle(24, 614, 492, 26);
            cboService.Items.AddRange(new object[] {
                "-- Select Service --",
                "UBD ONLY",
                "e-Gramaswaraj PFMS",
                "UBD & PFMS"
            });
            cboService.SelectedIndex = 0;
            cboService.SelectedIndexChanged += CboService_SelectedIndexChanged;
            this.Controls.Add(cboService);

            btnContinue = new Button();
            btnContinue.Text = "Continue to Deployment Tool  ->";
            btnContinue.Font = new Font("Segoe UI", 10.5F, FontStyle.Bold);
            btnContinue.BackColor = Color.FromArgb(16, 185, 129);
            btnContinue.ForeColor = Color.White;
            btnContinue.FlatStyle = FlatStyle.Flat;
            btnContinue.FlatAppearance.BorderSize = 0;
            btnContinue.Bounds = new Rectangle(110, 656, 320, 44);
            btnContinue.Cursor = Cursors.Hand;
            btnContinue.Click += BtnContinue_Click;
            this.Controls.Add(btnContinue);
        }

        private void LoadCleanEmptyState()
        {
            cboState.SelectedIndex = 0;
            cboDistrict.Items.Clear();
            cboDistrict.Items.Add("-- Select State First --");
            cboDistrict.SelectedIndex = 0;
            cboMandal.Items.Clear();
            cboMandal.Text = "";
            txtUserName.Text = "";
            txtWhatsApp.Text = "";
            cboDesignation.SelectedIndex = 0;
            txtDesignationOther.Text = "";
            txtDesignationOther.Visible = false;
            lblDesignationOther.Visible = false;
            cboService.SelectedIndex = 0;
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
        }

        private void CboDesignation_SelectedIndexChanged(object sender, EventArgs e)
        {
            string sel = cboDesignation.SelectedItem != null ? cboDesignation.SelectedItem.ToString() : "";
            bool isOthers = sel.Contains("Others") || sel.Contains("ఇతరులు");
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

        private bool _isUpdatingServiceSelection = false;
        private void CboService_SelectedIndexChanged(object sender, EventArgs e)
        {
            if (_isUpdatingServiceSelection) return;
            string selService = cboService.SelectedItem != null ? cboService.SelectedItem.ToString() : "";
            if (selService == "e-Gramaswaraj PFMS" || selService == "UBD & PFMS")
            {
                MessageBox.Show(
                    $"COMING SOON!\n\n'{selService}' సర్వీస్ త్వరలో అందుబాటులోకి రాబోతోంది (Coming Soon).\nప్రస్తుతం 'UBD ONLY' సర్వీస్ మాత్రమే అందుబాటులో ఉంది (Currently only 'UBD ONLY' is available).",
                    "Coming Soon - UBD ONLY Active",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);

                _isUpdatingServiceSelection = true;
                try
                {
                    cboService.SelectedIndex = 1; // Automatically select "UBD ONLY"
                }
                finally
                {
                    _isUpdatingServiceSelection = false;
                }
            }
        }

        private void BtnContinue_Click(object sender, EventArgs e)
        {
            // Validation: All fields mandatory, completely empty by default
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

            string mandal = cboMandal.Text.Trim();
            if (string.IsNullOrEmpty(mandal))
            {
                MessageBox.Show("Please enter or select your Mandal Name.", "Mandal Required", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                cboMandal.Focus();
                return;
            }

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
            if (designation.Contains("Others") || designation.Contains("ఇతరులు"))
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

            if (cboService.SelectedIndex <= 0 || cboService.SelectedItem == null || cboService.SelectedItem.ToString().StartsWith("--"))
            {
                MessageBox.Show("Please select your Service.", "Service Required", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                cboService.DroppedDown = true;
                return;
            }

            string chosenService = cboService.SelectedItem.ToString();
            if (chosenService == "e-Gramaswaraj PFMS" || chosenService == "UBD & PFMS")
            {
                MessageBox.Show(
                    $"COMING SOON!\n\n'{chosenService}' సర్వీస్ త్వరలో అందుబాటులోకి రాబోతోంది (Coming Soon).\nప్రస్తుతం 'UBD ONLY' సర్వీస్ మాత్రమే అందుబాటులో ఉంది.",
                    "Coming Soon - UBD ONLY Active",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
                cboService.SelectedIndex = 1;
                chosenService = "UBD ONLY";
            }

            SelectedState = cboState.SelectedItem.ToString();
            SelectedDistrict = cboDistrict.SelectedItem.ToString();
            SelectedMandalName = mandal;
            SelectedUserName = userName;
            SelectedWhatsAppNumber = whatsapp;
            SelectedDesignation = designation;
            SelectedService = chosenService;

            // Save office profile and operator details
            string officeName = $"{mandal} Mandal ({SelectedService})";
            SystemInfoHelper.SaveConfiguredOfficeProfile(SelectedState, SelectedDistrict, officeName, userName, SelectedMandalName);

            this.DialogResult = DialogResult.OK;
            this.Close();
        }
    }
}
