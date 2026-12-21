import { useEffect, useState } from "react";

import {
  Users,
  UserPlus,
  UserCheck,
  TrendingUp,
  Search,
  Plus,
  Trash2,
  X,
  Mail,
  Phone,
  Building2,
  Calendar,
} from "lucide-react";

const LEADS_KEY = "autosite_leads";
const DEFAULT_LEADS = [
    {
      id: 1,
      name: "Rahul Sharma",
      email: "rahul@gmail.com",
      phone: "+91 9876543210",
      company: "Tech Solutions",
      status: "New",
      date: "12 Dec 2026",
    },
    {
      id: 2,
      name: "Priya Verma",
      email: "priya@gmail.com",
      phone: "+91 9876543211",
      company: "Creative Studio",
      status: "Qualified",
      date: "11 Dec 2026",
    },
    {
      id: 3,
      name: "Aman Gupta",
      email: "aman@gmail.com",
      phone: "+91 9876543212",
      company: "Digital Agency",
      status: "Converted",
      date: "10 Dec 2026",
    },
    {
      id: 4,
      name: "Sneha Singh",
      email: "sneha@gmail.com",
      phone: "+91 9876543213",
      company: "Design Hub",
      status: "New",
      date: "09 Dec 2026",
    },
  ];

function Leads() {
  const [leads, setLeads] = useState(() => {
    try { return JSON.parse(localStorage.getItem(LEADS_KEY)) || DEFAULT_LEADS; } catch { return DEFAULT_LEADS; }
  });
  useEffect(() => { localStorage.setItem(LEADS_KEY, JSON.stringify(leads)); }, [leads]);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [showModal, setShowModal] = useState(false);

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    company: "",
  });

  // ADD NEW LEAD

  const addLead = (e) => {
    e.preventDefault();

    if (!form.name.trim() || !form.email.trim()) {
      return;
    }

    const newLead = {
      ...form,
      id: Date.now(),
      status: "New",
      date: new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
    };

    setLeads((previous) => [newLead, ...previous]);

    setForm({
      name: "",
      email: "",
      phone: "",
      company: "",
    });

    setShowModal(false);
  };

  // DELETE LEAD

  const deleteLead = (id) => {
    setLeads((previous) =>
      previous.filter((lead) => lead.id !== id)
    );
  };

  // UPDATE LEAD STATUS

  const updateStatus = (id, status) => {
    setLeads((previous) =>
      previous.map((lead) =>
        lead.id === id
          ? { ...lead, status }
          : lead
      )
    );
  };

  // SEARCH AND FILTER

  const filteredLeads = leads.filter((lead) => {
    const matchesSearch =
      lead.name.toLowerCase().includes(search.toLowerCase()) ||
      lead.email.toLowerCase().includes(search.toLowerCase()) ||
      lead.company.toLowerCase().includes(search.toLowerCase());

    const matchesFilter =
      filter === "All" || lead.status === filter;

    return matchesSearch && matchesFilter;
  });

  // STATISTICS

  const stats = [
    {
      title: "Total Leads",
      value: leads.length,
      icon: Users,
    },
    {
      title: "New Leads",
      value: leads.filter((l) => l.status === "New").length,
      icon: UserPlus,
    },
    {
      title: "Qualified Leads",
      value: leads.filter((l) => l.status === "Qualified").length,
      icon: UserCheck,
    },
    {
      title: "Converted Leads",
      value: leads.filter((l) => l.status === "Converted").length,
      icon: TrendingUp,
    },
  ];

  return (
    <div className="leads-page">

      {/* HEADER */}

      <div className="leads-header">

        <div>
          <span className="eyebrow">
            <Users size={15} />
            CUSTOMER MANAGEMENT
          </span>

          <h1>Leads Management</h1>

          <p>
            Manage your potential customers and grow your business.
          </p>
          <p className="meta-counter" style={{ marginTop: 8 }}>Demo data stored locally in this browser (not synced to the API).</p>
        </div>

        <button
          className="lead-add-btn"
          onClick={() => setShowModal(true)}
        >
          <Plus size={18} />
          Add New Lead
        </button>

      </div>

      {/* STATISTICS */}

      <section className="leads-stats">

        {stats.map((stat) => {
          const Icon = stat.icon;

          return (
            <div className="lead-stat-card" key={stat.title}>

              <div className="lead-stat-top">
                <span>{stat.title}</span>
                <Icon size={22} />
              </div>

              <h2>{stat.value}</h2>

              <p>Local demo data</p>

            </div>
          );
        })}

      </section>

      {/* LEADS TABLE */}

      <section className="leads-table-section">

        <div className="leads-section-heading">

          <div>
            <h2>All Leads</h2>
            <p>View and manage your customer information.</p>
          </div>

        </div>

        {/* SEARCH AND FILTER */}

        <div className="leads-toolbar">

          <div className="leads-search">

            <Search size={18} />

            <input
              type="text"
              placeholder="Search leads..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

          </div>

          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="All">All Leads</option>
            <option value="New">New</option>
            <option value="Qualified">Qualified</option>
            <option value="Converted">Converted</option>
          </select>

        </div>

        {/* TABLE */}

        <div className="leads-table-wrapper">

          <table className="leads-table">

            <thead>
              <tr>
                <th>CONTACT</th>
                <th>COMPANY</th>
                <th>DATE ADDED</th>
                <th>STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>

            <tbody>

              {filteredLeads.map((lead) => (

                <tr key={lead.id}>

                  <td>

                    <div className="lead-contact">

                      <div className="lead-avatar">
                        {lead.name.charAt(0).toUpperCase()}
                      </div>

                      <div>
                        <h3>{lead.name}</h3>

                        <span>
                          <Mail size={12} />
                          {lead.email}
                        </span>

                        <span>
                          <Phone size={12} />
                          {lead.phone || "Not provided"}
                        </span>

                      </div>

                    </div>

                  </td>

                  <td>
                    <div className="lead-company">
                      <Building2 size={15} />
                      {lead.company || "Not provided"}
                    </div>
                  </td>

                  <td>
                    <div className="lead-date">
                      <Calendar size={14} />
                      {lead.date}
                    </div>
                  </td>

                  <td>

                    <select
                      className={`lead-status ${lead.status.toLowerCase()}`}
                      value={lead.status}
                      onChange={(e) =>
                        updateStatus(lead.id, e.target.value)
                      }
                    >
                      <option value="New">New</option>
                      <option value="Qualified">Qualified</option>
                      <option value="Converted">Converted</option>
                    </select>

                  </td>

                  <td>

                    <button
                      className="lead-delete-btn"
                      onClick={() => deleteLead(lead.id)}
                      title="Delete lead"
                    >
                      <Trash2 size={17} />
                    </button>

                  </td>

                </tr>

              ))}

              {filteredLeads.length === 0 && (

                <tr>
                  <td colSpan="5">
                    <div className="leads-empty">
                      <Users size={35} />
                      <h3>No leads found</h3>
                      <p>Try changing your search or filter.</p>
                    </div>
                  </td>
                </tr>

              )}

            </tbody>

          </table>

        </div>

      </section>

      {/* ADD LEAD MODAL */}

      {showModal && (

        <div className="lead-modal-overlay">

          <div className="lead-modal">

            <div className="lead-modal-heading">

              <div>
                <h2>Add New Lead</h2>
                <p>Enter your customer's information.</p>
              </div>

              <button
                onClick={() => setShowModal(false)}
              >
                <X size={20} />
              </button>

            </div>

            <form onSubmit={addLead}>

              <label>Full Name *</label>

              <input
                type="text"
                placeholder="Enter full name"
                value={form.name}
                onChange={(e) =>
                  setForm({ ...form, name: e.target.value })
                }
                required
              />

              <label>Email Address *</label>

              <input
                type="email"
                placeholder="Enter email address"
                value={form.email}
                onChange={(e) =>
                  setForm({ ...form, email: e.target.value })
                }
                required
              />

              <label>Phone Number</label>

              <input
                type="tel"
                placeholder="Enter phone number"
                value={form.phone}
                onChange={(e) =>
                  setForm({ ...form, phone: e.target.value })
                }
              />

              <label>Company Name</label>

              <input
                type="text"
                placeholder="Enter company name"
                value={form.company}
                onChange={(e) =>
                  setForm({ ...form, company: e.target.value })
                }
              />

              <button
                type="submit"
                className="lead-add-btn lead-submit"
              >
                <Plus size={17} />
                Save Lead
              </button>

            </form>

          </div>

        </div>

      )}

    </div>
  );
}

export default Leads;