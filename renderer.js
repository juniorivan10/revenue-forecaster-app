// State
let state = {
  sfPath: null,
  revPaths: [],  // Array to support multiple revenue files
  outputDir: null,
  isProcessing: false
};

// DOM Elements
const sfDropZone = document.getElementById('sfDropZone');
const revDropZone = document.getElementById('revDropZone');
const sfFileName = document.getElementById('sfFileName');
const revFileName = document.getElementById('revFileName');
const startDateInput = document.getElementById('startDate');
const outputPathSpan = document.getElementById('outputPath');
const selectFolderBtn = document.getElementById('selectFolderBtn');
const runBtn = document.getElementById('runBtn');
const inputSection = document.getElementById('inputSection');
const resultsSection = document.getElementById('resultsSection');
const errorSection = document.getElementById('errorSection');
const newForecastBtn = document.getElementById('newForecastBtn');
const tryAgainBtn = document.getElementById('tryAgainBtn');

// Initialize
async function init() {
  // Get default output directory
  state.outputDir = await window.electronAPI.getDefaultOutputDir();
  outputPathSpan.textContent = state.outputDir;

  // Set default date to start of current year
  const now = new Date();
  startDateInput.value = `${now.getFullYear()}-01-01`;

  setupDropZones();
  setupButtons();
}

// Setup drag and drop
function setupDropZones() {
  [sfDropZone, revDropZone].forEach(zone => {
    const type = zone.dataset.type;
    const isRevenue = type === 'revenue';

    // Drag events
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('dragover');
    });

    zone.addEventListener('dragleave', () => {
      zone.classList.remove('dragover');
    });

    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dragover');

      const files = e.dataTransfer.files;
      if (files.length > 0) {
        if (isRevenue) {
          // Revenue supports multiple files
          handleRevenueFiles(Array.from(files));
        } else {
          handleFile(files[0], type);
        }
      }
    });

    // Click to select file(s)
    zone.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.csv';
      if (isRevenue) {
        input.multiple = true;  // Allow multiple file selection for revenue
      }
      input.onchange = (e) => {
        if (e.target.files.length > 0) {
          if (isRevenue) {
            handleRevenueFiles(Array.from(e.target.files));
          } else {
            handleFile(e.target.files[0], type);
          }
        }
      };
      input.click();
    });
  });

  // Prevent default drag behavior on window
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
}

// Handle dropped/selected file (for Salesforce - single file)
function handleFile(file, type) {
  if (!file.name.endsWith('.csv')) {
    showError('Please select a CSV file');
    return;
  }

  if (type === 'salesforce') {
    state.sfPath = file.path;
    sfFileName.textContent = file.name;
    sfDropZone.classList.add('has-file');
  }

  updateRunButton();
}

// Handle multiple revenue files
function handleRevenueFiles(files) {
  // Filter to only CSV files
  const csvFiles = files.filter(f => f.name.endsWith('.csv'));

  if (csvFiles.length === 0) {
    showError('Please select CSV file(s)');
    return;
  }

  // Add new files to existing selection (or replace if user wants fresh start)
  state.revPaths = csvFiles.map(f => f.path);

  // Update display
  if (state.revPaths.length === 1) {
    revFileName.textContent = csvFiles[0].name;
  } else {
    revFileName.textContent = `${state.revPaths.length} files selected`;
  }
  revDropZone.classList.add('has-file');

  updateRunButton();
}

// Setup button handlers
function setupButtons() {
  selectFolderBtn.addEventListener('click', async () => {
    const folder = await window.electronAPI.selectOutputFolder();
    if (folder) {
      state.outputDir = folder;
      outputPathSpan.textContent = folder;
    }
  });

  runBtn.addEventListener('click', runForecast);
  newForecastBtn.addEventListener('click', resetToInput);
  tryAgainBtn.addEventListener('click', resetToInput);
  document.getElementById('exportRunRatesBtn').addEventListener('click', exportRunRatesCSV);
}

// Update run button state
function updateRunButton() {
  runBtn.disabled = !state.sfPath || state.revPaths.length === 0 || state.isProcessing;
}

// Run the forecast
async function runForecast() {
  if (state.isProcessing) return;

  state.isProcessing = true;
  updateRunButton();

  // Show loading state
  const btnText = runBtn.querySelector('.btn-text');
  const btnLoading = runBtn.querySelector('.btn-loading');
  btnText.style.display = 'none';
  btnLoading.style.display = 'flex';

  try {
    // Join multiple revenue paths with comma for the CLI
    const revPath = state.revPaths.join(',');

    const result = await window.electronAPI.runForecast({
      sfPath: state.sfPath,
      revPath: revPath,
      startDate: startDateInput.value,
      outputDir: state.outputDir
    });

    console.log('Forecast result:', result);

    if (result.error) {
      // Build a helpful error message
      let errorMsg = result.error;
      if (result.details) {
        errorMsg += '\n\n' + result.details;
      }
      showError(errorMsg);
      return;
    }

    showResults(result);
  } catch (error) {
    console.error('Forecast error:', error);
    showError(error.message || 'An error occurred while running the forecast');
  } finally {
    state.isProcessing = false;
    updateRunButton();
    btnText.style.display = 'flex';
    btnLoading.style.display = 'none';
  }
}

// Show results
function showResults(data) {
  inputSection.style.display = 'none';
  errorSection.style.display = 'none';
  resultsSection.style.display = 'block';

  // Update summary cards
  document.getElementById('totalOpps').textContent = data.total_won_live_opps || data.summary?.total_won_live_opps || '-';
  document.getElementById('matchedOpps').textContent = data.matched_opps || data.summary?.matched_opps || '-';
  document.getElementById('unmatchedOpps').textContent = data.unmatched_opps || data.summary?.unmatched_opps || '-';

  const actualRevenue = data.total_actual_revenue || data.summary?.total_actual_revenue || 0;
  const forecastRevenue = data.total_forecast_to_year_end || data.summary?.total_forecast_to_year_end || 0;
  const totalRevenue = data.total_projected_revenue || data.summary?.total_projected_revenue || 0;

  document.getElementById('actualRevenue').textContent = formatCurrency(actualRevenue);
  document.getElementById('forecastRevenue').textContent = formatCurrency(forecastRevenue);
  document.getElementById('totalRevenue').textContent = formatCurrency(totalRevenue);

  // Update run rates
  const summary = data.summary || data;

  document.getElementById('monthlyRunRate').textContent = formatCurrency(summary.monthly_run_rate || 0);
  document.getElementById('monthlyActual').textContent = `Actual: ${formatCurrency(summary.monthly_actual || 0)}`;

  document.getElementById('q1RunRate').textContent = formatCurrency(summary.q1_run_rate || 0);
  document.getElementById('q1Actual').textContent = `Actual: ${formatCurrency(summary.q1_actual || 0)}`;

  document.getElementById('q2RunRate').textContent = formatCurrency(summary.q2_run_rate || 0);
  document.getElementById('q2Actual').textContent = `Actual: ${formatCurrency(summary.q2_actual || 0)}`;

  document.getElementById('q3RunRate').textContent = formatCurrency(summary.q3_run_rate || 0);
  document.getElementById('q3Actual').textContent = `Actual: ${formatCurrency(summary.q3_actual || 0)}`;

  document.getElementById('q4RunRate').textContent = formatCurrency(summary.q4_run_rate || 0);
  document.getElementById('q4Actual').textContent = `Actual: ${formatCurrency(summary.q4_actual || 0)}`;

  document.getElementById('yearlyRunRate').textContent = formatCurrency(summary.yearly_run_rate || 0);
  document.getElementById('yearlyActual').textContent = `Actual: ${formatCurrency(summary.yearly_actual || 0)}`;

  // Update opportunity run rates table
  const oppRunRatesBody = document.getElementById('opportunityRunRatesBody');
  const oppRunRatesSection = document.getElementById('opportunityRunRatesSection');
  oppRunRatesBody.innerHTML = '';

  const oppRunRates = data.opportunity_run_rates || [];
  state.lastOppRunRates = oppRunRates;  // Store for CSV export
  if (oppRunRates.length > 0) {
    oppRunRatesSection.style.display = 'block';
    oppRunRates.forEach(opp => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td title="${opp.account_name || ''}">${opp.opportunity_name || opp.account_name || '-'}</td>
        <td class="currency">${formatCurrency(opp.actual_revenue || 0)}</td>
        <td class="currency">${formatCurrency(opp.q1_run_rate || 0)}</td>
        <td class="currency">${formatCurrency(opp.q2_run_rate || 0)}</td>
        <td class="currency">${formatCurrency(opp.q3_run_rate || 0)}</td>
        <td class="currency">${formatCurrency(opp.q4_run_rate || 0)}</td>
        <td class="currency">${formatCurrency(opp.yearly_run_rate || 0)}</td>
      `;
      oppRunRatesBody.appendChild(tr);
    });
  } else {
    oppRunRatesSection.style.display = 'none';
  }

  // Update file list
  const fileList = document.getElementById('fileList');
  fileList.innerHTML = '';

  const files = data.files || {};
  const fileDescriptions = {
    'summary_csv': 'Opportunity Summary (CSV)',
    'forecast_csv': 'Weekly Forecast (CSV)',
    'unmatched_revenue_csv': 'Unmatched Revenue (CSV)',
    'unmatched_opps_csv': 'Unmatched Opportunities (CSV)',
    'executive_doc': 'Executive Summary (Word)'
  };

  Object.entries(files).forEach(([key, path]) => {
    if (path) {
      const li = document.createElement('li');
      li.textContent = `${fileDescriptions[key] || key}: ${path}`;
      fileList.appendChild(li);
    }
  });

  // If we have the output from the terminal, parse it for file info
  if (data.output && fileList.children.length === 0) {
    const outputMatch = data.output.match(/OUTPUT FILES[\s\S]*?Done!/);
    if (outputMatch) {
      const li = document.createElement('li');
      li.textContent = `Files saved to: ${state.outputDir}`;
      fileList.appendChild(li);
    }
  }

  // Show unmatched data if available
  const unmatchedSection = document.getElementById('unmatchedSection');
  if (data.unmatched_revenue_list || data.unmatched_opps_list) {
    unmatchedSection.style.display = 'block';

    if (data.unmatched_revenue_list && data.unmatched_revenue_list.length > 0) {
      const container = document.querySelector('#unmatchedRevenueTable .table-container');
      container.innerHTML = createTable(['Media House', 'Revenue'], data.unmatched_revenue_list);
    }

    if (data.unmatched_opps_list && data.unmatched_opps_list.length > 0) {
      const container = document.querySelector('#unmatchedOppsTable .table-container');
      container.innerHTML = createTable(['Account', 'Opportunity'], data.unmatched_opps_list);
    }
  } else {
    unmatchedSection.style.display = 'none';
  }
}

// Show error
function showError(message) {
  inputSection.style.display = 'none';
  resultsSection.style.display = 'none';
  errorSection.style.display = 'block';

  const errorEl = document.getElementById('errorMessage');
  // Preserve newlines and format error message
  errorEl.style.whiteSpace = 'pre-wrap';
  errorEl.style.textAlign = 'left';
  errorEl.style.maxHeight = '300px';
  errorEl.style.overflow = 'auto';
  errorEl.style.fontSize = '0.85rem';
  errorEl.textContent = message;
}

// Reset to input view
function resetToInput() {
  resultsSection.style.display = 'none';
  errorSection.style.display = 'none';
  inputSection.style.display = 'block';

  // Reset file selections
  state.sfPath = null;
  state.revPaths = [];
  sfFileName.textContent = 'No file selected';
  revFileName.textContent = 'No file selected';
  sfDropZone.classList.remove('has-file');
  revDropZone.classList.remove('has-file');

  updateRunButton();
}

// Export Run Rates by Opportunity as CSV
async function exportRunRatesCSV() {
  const oppRunRates = state.lastOppRunRates || [];
  if (oppRunRates.length === 0) return;

  // Build CSV content
  const headers = ['Opportunity', 'Account', 'Actual Revenue', 'Q1 Run Rate', 'Q2 Run Rate', 'Q3 Run Rate', 'Q4 Run Rate', 'Year Run Rate'];
  const rows = oppRunRates.map(opp => [
    `"${(opp.opportunity_name || '').replace(/"/g, '""')}"`,
    `"${(opp.account_name || '').replace(/"/g, '""')}"`,
    (opp.actual_revenue || 0).toFixed(2),
    (opp.q1_run_rate || 0).toFixed(2),
    (opp.q2_run_rate || 0).toFixed(2),
    (opp.q3_run_rate || 0).toFixed(2),
    (opp.q4_run_rate || 0).toFixed(2),
    (opp.yearly_run_rate || 0).toFixed(2)
  ]);

  const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');

  // Save via Electron dialog
  const filePath = await window.electronAPI.saveCSV(csv, 'opportunity_run_rates.csv');
  if (filePath) {
    console.log('Exported to:', filePath);
  }
}

// Utility functions
function formatCurrency(value) {
  const num = parseFloat(value) || 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(num);
}

function createTable(headers, data) {
  let html = '<table><thead><tr>';
  headers.forEach(h => html += `<th>${h}</th>`);
  html += '</tr></thead><tbody>';

  data.slice(0, 10).forEach(row => {
    html += '<tr>';
    Object.values(row).forEach(val => html += `<td>${val}</td>`);
    html += '</tr>';
  });

  html += '</tbody></table>';
  if (data.length > 10) {
    html += `<p style="color: var(--text-secondary); margin-top: 8px;">...and ${data.length - 10} more</p>`;
  }

  return html;
}

// Initialize on load
init();
