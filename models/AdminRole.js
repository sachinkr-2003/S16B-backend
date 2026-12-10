import mongoose from 'mongoose';

const DEFAULT_PERMISSIONS = [
  'dashboard_view', 'users_view', 'users_manage',
  'deposits_view', 'deposits_manage', 'withdrawals_view', 'withdrawals_manage',
  'daily_transactions', 'payment_settings', 'bets_view',
  'game_lottery', 'game_wingo', 'game_andar_bahar', 'game_aviator', 'game_mines',
  'game_vortex', 'game_teen_patti', 'game_dragon_tiger', 'game_roulette',
  'game_horse_racing', 'game_cricket',
  'winners_lottery', 'winners_wingo', 'winners_andar_bahar', 'winners_aviator',
  'winners_mines', 'winners_vortex', 'winners_teen_patti', 'winners_dragon_tiger',
  'winners_horse_racing', 'winners_roulette',
  'roles_management', 'support_settings',
];

const adminRoleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true },
    description: { type: String, default: '' },
    permissions: { type: [String], default: [] },
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true }
);

adminRoleSchema.methods.hasPermission = function hasPermission(perm) {
  if (this.slug === 'super-admin' || this.isSystem) return true;
  if (!perm) return true;
  const aliases = [perm];
  if (perm === 'dashboard') aliases.push('dashboard_view');
  if (perm === 'dashboard_view') aliases.push('dashboard');
  return Array.isArray(this.permissions) && aliases.some((p) => this.permissions.includes(p));
};

adminRoleSchema.statics.permissionCatalog = function permissionCatalog() {
  return {
    'Overview & Users': [
      { key: 'dashboard_view', label: 'View Dashboard' },
      { key: 'users_view', label: 'View Players & Ledger' },
      { key: 'users_manage', label: 'Manage Players & Balance' },
    ],
    'Payments & Banking': [
      { key: 'deposits_view', label: 'View Deposits' },
      { key: 'deposits_manage', label: 'Approve / Reject Deposits' },
      { key: 'withdrawals_view', label: 'View Withdrawals' },
      { key: 'withdrawals_manage', label: 'Approve / Reject Withdrawals' },
      { key: 'daily_transactions', label: 'Daily Transactions Ledger' },
      { key: 'payment_settings', label: 'Payment & Global Settings' },
    ],
    'Bets Monitoring': [
      { key: 'bets_view', label: 'Monitor All Game Bets' },
    ],
    'Game Results & Controls': [
      { key: 'game_lottery', label: '2-Digit Lottery Control' },
      { key: 'game_wingo', label: 'WinGo Control' },
      { key: 'game_andar_bahar', label: 'Andar Bahar Control' },
      { key: 'game_aviator', label: 'Aviator Control' },
      { key: 'game_mines', label: 'Mines Control' },
      { key: 'game_vortex', label: 'Vortex Control' },
      { key: 'game_teen_patti', label: 'Teen Patti Control' },
      { key: 'game_dragon_tiger', label: 'Dragon Tiger Control' },
      { key: 'game_roulette', label: 'Roulette Control' },
      { key: 'game_horse_racing', label: 'Horse Racing Control' },
      { key: 'game_cricket', label: 'Cricket Sportsbook Control' },
    ],
    'Winner Reports': [
      { key: 'winners_lottery', label: 'Lottery Winners' },
      { key: 'winners_wingo', label: 'WinGo Winners' },
      { key: 'winners_andar_bahar', label: 'Andar Bahar Winners' },
      { key: 'winners_aviator', label: 'Aviator Winners' },
      { key: 'winners_mines', label: 'Mines Winners' },
      { key: 'winners_vortex', label: 'Vortex Winners' },
      { key: 'winners_teen_patti', label: 'Teen Patti Winners' },
      { key: 'winners_dragon_tiger', label: 'Dragon Tiger Winners' },
      { key: 'winners_horse_racing', label: 'Horse Racing Winners' },
      { key: 'winners_roulette', label: 'Roulette Winners' },
    ],
    'System & Administration': [
      { key: 'roles_management', label: 'Staff & Role Permissions' },
      { key: 'support_settings', label: 'Support Settings' },
    ],
  };
};

adminRoleSchema.statics.ensureDefaults = async function ensureDefaults() {
  const presets = [
    {
      name: 'Super Admin',
      slug: 'super-admin',
      description: 'Full unrestricted access across all platform modules',
      permissions: DEFAULT_PERMISSIONS,
      isSystem: true,
    },
    {
      name: 'Finance Manager',
      slug: 'finance-manager',
      description: 'Manage deposits, withdrawals, player ledger and payment settings',
      permissions: [
        'dashboard_view', 'users_view', 'deposits_view', 'deposits_manage',
        'withdrawals_view', 'withdrawals_manage', 'daily_transactions', 'payment_settings',
      ],
      isSystem: false,
    },
    {
      name: 'Game Controller',
      slug: 'game-controller',
      description: 'Monitor bets and manage game controls & results',
      permissions: [
        'dashboard_view', 'bets_view',
        'game_lottery', 'game_wingo', 'game_andar_bahar', 'game_aviator',
        'game_mines', 'game_vortex', 'game_teen_patti', 'game_dragon_tiger',
        'game_roulette', 'game_horse_racing', 'game_cricket',
      ],
      isSystem: false,
    },
    {
      name: 'Support Agent',
      slug: 'support-agent',
      description: 'View players, deposits, withdrawals and support settings',
      permissions: ['dashboard_view', 'users_view', 'deposits_view', 'withdrawals_view', 'support_settings'],
      isSystem: false,
    },
  ];

  for (const preset of presets) {
    await this.findOneAndUpdate(
      { slug: preset.slug },
      { $setOnInsert: preset },
      { upsert: true, new: true }
    );
  }
  return this.findOne({ slug: 'super-admin' });
};

const AdminRole = mongoose.model('AdminRole', adminRoleSchema);

export default AdminRole;
