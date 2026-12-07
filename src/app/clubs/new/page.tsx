import { CreateClubForm } from "@/components/CreateClubForm";

export default function NewClub() {
  return (
    <main>
      <h1>Start a club</h1>
      <p className="lede">You&apos;ll get an invite link to share. Anyone with the link can see inside the club, so share it only with members.</p>
      <CreateClubForm />
    </main>
  );
}
