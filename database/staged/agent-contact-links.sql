-- An agent's optional support contacts; never exposed through the agent directory.
CREATE TABLE IF NOT EXISTS website_agent_contact_channels (
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 whatsapp TEXT CHECK(whatsapp IS NULL OR (
  length(whatsapp) BETWEEN 9 AND 16 AND substr(whatsapp,1,1)='+' AND substr(whatsapp,2,1) BETWEEN '1' AND '9'
  AND substr(whatsapp,2) NOT GLOB '*[^0-9]*'
 )),
 telegram TEXT CHECK(telegram IS NULL OR (
  length(telegram) BETWEEN 5 AND 32 AND telegram NOT GLOB '*[^a-z0-9_]*'
  AND substr(telegram,1,1) GLOB '[a-z]' AND substr(telegram,-1,1) GLOB '[a-z0-9]'
 ))
);
