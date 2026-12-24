"use client";
import { AddressBookCard } from '@/components/contacts/AddressBookCard';
import { useState } from 'react';
import { useContacts } from '@/context/ContactContext';
import { Avatar, SearchBar, FAB } from '@/components/ui';
import PageLayout from '@/components/PageLayout';
import Link from 'next/link';
import { Contact2, SearchX } from 'lucide-react';

export default function ContactsListPage() {
  const { contacts } = useContacts();
  const [searchTerm, setSearchTerm] = useState('');

  const filteredContacts = contacts.filter((c: any) =>
    c.name.toLowerCase().includes(searchTerm.toLowerCase())
  ).sort((a: any, b: any) => a.name.localeCompare(b.name));

  const groups = filteredContacts.reduce((acc: Record<string, any[]>, contact: any) => {
    const letter = contact.name[0].toUpperCase();
    if (!acc[letter]) acc[letter] = [];
    acc[letter].push(contact);
    return acc;
  }, {} as Record<string, any[]>);

  return (
    <PageLayout brandSide="left">
    <div className="pb-32 relative overflow-hidden">
      <div className="bg-[var(--md-sys-color-background)] px-4 pb-3 pt-4">
        <div className="mb-4 flex items-start justify-between gap-3">
          {/* Title with decorative shapes alongside */}
          <div className="relative">
            <div className="pointer-events-none absolute -top-2 -right-10 w-14 h-14 rounded-full bg-[#6D5DF6] opacity-10" />
            <div className="pointer-events-none absolute top-4 -right-5 w-5 h-5 rotate-45 bg-[#FF6B6B] opacity-20" />
            <div className="pointer-events-none absolute -top-1 -right-20 w-2.5 h-2.5 rounded-full bg-[#34D399] opacity-50" />
            <h1 className="text-3xl font-semibold text-[var(--md-sys-color-on-background)] mb-1">Contacts</h1>
            <p className="text-[#5A6178]">Your people on Settle Exchange</p>
          </div>
        </div>

        <AddressBookCard contacts={contacts} />

        <SearchBar value={searchTerm} onChange={setSearchTerm} />
      </div>

      <div className="mt-4 space-y-8 px-2">
        {Object.keys(groups).length === 0 ? (
          <div className="mx-2 flex flex-col items-center justify-center rounded-[32px] border border-[#E7E5F6] bg-white px-6 py-16 text-center shadow-[0_8px_24px_rgba(79,70,229,0.06)]">
            <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6]">
              <SearchX className="h-8 w-8" />
            </div>
            <h3 className="text-lg font-semibold text-[var(--md-sys-color-on-surface)]">No contacts found</h3>
            <p className="mt-2 text-sm text-[#5A6178]">Try a different search term or add a new contact to get started.</p>
          </div>
        ) : (
          Object.keys(groups).map((letter) => (
            <div key={letter} className="relative">
              <div className="sticky top-20 z-10 ml-3 py-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-[#5A6178]">
                {letter}
              </div>
              <div className="space-y-2">
                {groups[letter].map((c: any) => (
                  <Link key={c.id} href={`/contacts/${c.id}`} className="flex items-center gap-4 rounded-[24px] border border-[#E7E5F6] bg-white p-4 shadow-[0_6px_18px_rgba(79,70,229,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(79,70,229,0.08)]">
                    <Avatar initials={c.initials} color={c.color} />
                    <div className="flex-1">
                      <div className="font-semibold text-[var(--md-sys-color-on-surface)]">{c.name}</div>
                      <div className="text-sm text-[#5A6178]">{c.defaultProvider}</div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      <FAB href="/contacts/add" />
    </div>
    </PageLayout>
  );
}
